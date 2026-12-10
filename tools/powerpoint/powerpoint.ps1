param(
    [Parameter(Mandatory = $true, ParameterSetName = 'Production')][string]$Request,
    [Parameter(Mandatory = $true, ParameterSetName = 'Setup')][switch]$CheckSetup
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
if ($CheckSetup) {
    $supportedPowerShell = $PSVersionTable.PSVersion.Major -eq 5 -and $PSVersionTable.PSVersion.Minor -eq 1
    Add-Type -AssemblyName System.Drawing
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    Add-Type -Path (Join-Path $PSScriptRoot 'Native.cs') -ReferencedAssemblies System.Drawing
    @{
        powershell = $supportedPowerShell
        powerpoint = $null -ne [type]::GetTypeFromProgID('PowerPoint.Application')
        desktop = [SlideVideo.Native]::HasInteractiveDesktop()
    } | ConvertTo-Json -Compress
    exit 0
}
$requestFile = [IO.Path]::GetFullPath($Request)
$job = Get-Content -Raw -Encoding UTF8 -LiteralPath $requestFile | ConvertFrom-Json
$directory = [IO.Path]::GetFullPath($job.directory)
$utf8 = [Text.UTF8Encoding]::new($false)
if ($job.mode -eq 'stop-recorder') {
    if ($job.version -ne 1) { throw 'Unsupported recorder shutdown request.' }
    Add-Type -AssemblyName System.Drawing
    Add-Type -Path (Join-Path $PSScriptRoot 'Native.cs') -ReferencedAssemblies System.Drawing
    [SlideVideo.Native]::StopRecorder([int]$job.recorder_pid, [long]$job.recorder_started_ticks, [string]$job.recorder_process_name)
    exit 0
}
$app = $null
$presentation = $null
$show = $null
$recorder = $null
$recorderError = $null
$mutex = $null
$locked = $false
$createdApplication = $false
$clock = [Diagnostics.Stopwatch]::StartNew()
$origin = 0.0
$skippedMs = 0.0
$plannedSkips = @()
$nextSkipIndex = 0
$appliedSkips = [Collections.Generic.List[object]]::new()
$events = [Collections.Generic.List[object]]::new()
$markers = [Collections.Generic.List[object]]::new()
$references = [Collections.Generic.List[object]]::new()
$cleanup = [Collections.Generic.List[string]]::new()
$activeMedia = [Collections.Generic.List[object]]::new()
$annotationMonitors = [Collections.Generic.List[object]]::new()
$annotationGeometry = [Collections.Generic.List[object]]::new()
$resolvedTextTargets = @{}
$collectAnnotations = $false
$annotationStartBeforeMs = [double]::PositiveInfinity
$activeVisit = ''
$activeScene = ''
$failure = $null
$result = $null
$parentStartedTicks = $null
$ppPlaying = 0
$ppPaused = 1
$ppStopped = 2
$script:ffmpegVersion = 'not required'
$geometry = $null

function Write-Json([string]$name, $value) {
    $path = Join-Path $directory $name
    [IO.File]::WriteAllText(($path + '.tmp'), (ConvertTo-Json -InputObject $value -Depth 50), $utf8)
    Move-Item -LiteralPath ($path + '.tmp') -Destination $path -Force
}
function Fail([string]$code, [string]$message) { throw ($code + ': ' + $message) }
function Check-Cancel {
    if (Test-Path -LiteralPath (Join-Path $directory 'cancel')) { Fail 'INTERRUPTED' 'Native production was cancelled.' }
    if ($job.parent_pid -gt 0) {
        try { $parent = [Diagnostics.Process]::GetProcessById([int]$job.parent_pid) }
        catch { Fail 'INTERRUPTED' 'The CLI process exited.' }
        if ($null -ne $parentStartedTicks -and $parent.StartTime.ToUniversalTime().Ticks -ne $parentStartedTicks) { Fail 'INTERRUPTED' 'The CLI process identity changed.' }
    }
}
function Schedule-Now {
    return ($clock.Elapsed.TotalMilliseconds - $origin) + $script:skippedMs
}
function Wait-Until([double]$deadline) {
    while ($clock.Elapsed.TotalMilliseconds -lt $deadline) {
        Check-Cancel
        if ($null -ne $recorder -and $recorder.HasExited) { Fail 'POWERPOINT_CAPTURE' 'FFmpeg exited during native playback.' }
        if ($activeMedia.Count -gt 0) { Check-Media }
        if ($collectAnnotations) { Check-Annotations }
        $remaining = $deadline - $clock.Elapsed.TotalMilliseconds
        if ($collectAnnotations) {
            foreach ($monitor in $annotationMonitors) {
                if (!$monitor.complete) { $remaining = [Math]::Min($remaining, $monitor.next_sample_ms - (Schedule-Now)) }
            }
        }
        if ($remaining -gt 4) { Start-Sleep -Milliseconds ([Math]::Min(20, [int]($remaining - 1))) }
        else { [Threading.Thread]::Sleep(1) }
    }
    if ($collectAnnotations) { Check-Annotations }
}
function Wait-UntilSchedule([double]$targetMs) {
    while ((Schedule-Now) -lt $targetMs) {
        Check-Cancel
        if ($null -ne $recorder -and $recorder.HasExited) { Fail 'POWERPOINT_CAPTURE' 'FFmpeg exited during native playback.' }
        if ($activeMedia.Count -gt 0) { Check-Media }
        if ($collectAnnotations) { Check-Annotations }
        $now = Schedule-Now
        if ($now -ge $targetMs) { break }
        if ($script:nextSkipIndex -lt $script:plannedSkips.Count) {
            $nextSkip = $script:plannedSkips[$script:nextSkipIndex]
            if ([double]$nextSkip.schedule_start_ms -le $targetMs -and $now -ge [double]$nextSkip.schedule_start_ms) {
                $script:nextSkipIndex++
                $remainingSkip = [double]$nextSkip.schedule_end_ms - (Schedule-Now)
                if ($remainingSkip -gt 0) {
                    $appliedSkips.Add(@{ record_at_ms = ($clock.Elapsed.TotalMilliseconds - $origin); skip_ms = $remainingSkip })
                    $script:skippedMs += $remainingSkip
                }
                continue
            }
        }
        $remaining = $targetMs - $now
        if ($script:nextSkipIndex -lt $script:plannedSkips.Count -and [double]$script:plannedSkips[$script:nextSkipIndex].schedule_start_ms -le $targetMs) {
            $remaining = [Math]::Min($remaining, [double]$script:plannedSkips[$script:nextSkipIndex].schedule_start_ms - $now)
        }
        if ($collectAnnotations) {
            foreach ($monitor in $annotationMonitors) {
                if (!$monitor.complete) { $remaining = [Math]::Min($remaining, $monitor.next_sample_ms - $now) }
            }
        }
        if ($remaining -gt 4) { Start-Sleep -Milliseconds ([Math]::Min(20, [int]($remaining - 1))) }
        else { [Threading.Thread]::Sleep(1) }
    }
    if ($collectAnnotations) { Check-Annotations }
}
function File-Hash([string]$file) { return (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant() }
function Part-Name([string]$owner, [string]$target) {
    $uri = [Uri]::new([Uri]::new('http://slidevideo/' + $owner), $target)
    if ($uri.Host -ne 'slidevideo') { Fail 'POWERPOINT_DEPENDENCY' ('External package target ' + $target) }
    return [Uri]::UnescapeDataString($uri.AbsolutePath.TrimStart('/'))
}
function Read-Part($zip, [string]$name) {
    $entry = $zip.GetEntry($name)
    if ($null -eq $entry) { Fail 'POWERPOINT_PACKAGE' ('Missing PPTX part ' + $name) }
    $reader = [IO.StreamReader]::new($entry.Open())
    try { return [xml]$reader.ReadToEnd() } finally { $reader.Dispose() }
}
function Part-Hash($zip, [string]$name) {
    $entry = $zip.GetEntry($name)
    if ($null -eq $entry) { Fail 'POWERPOINT_PACKAGE' ('Missing embedded media ' + $name) }
    $stream = $entry.Open()
    $sha = [Security.Cryptography.SHA256]::Create()
    try { return [BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-', '').ToLowerInvariant() }
    finally { $sha.Dispose(); $stream.Dispose() }
}
function Read-SlideNotes($zip, [string]$slidePart, $slideRelations) {
    $notesRelation = $null
    foreach ($relationship in $slideRelations.Values) {
        if ($relationship.GetAttribute('TargetMode') -ne 'External' -and $relationship.GetAttribute('Type').EndsWith('/notesSlide')) {
            $notesRelation = $relationship
            break
        }
    }
    if ($null -eq $notesRelation) { return $null }
    $notesPart = Part-Name $slidePart $notesRelation.GetAttribute('Target')
    if ($null -eq $zip.GetEntry($notesPart)) { return $null }
    $notesXml = Read-Part $zip $notesPart
    $paragraphs = [Collections.Generic.List[string]]::new()
    foreach ($shape in $notesXml.SelectNodes('//*[local-name()="sp"]')) {
        $placeholder = $shape.SelectSingleNode('./*[local-name()="nvSpPr"]/*[local-name()="nvPr"]/*[local-name()="ph"][@type="body"]')
        if ($null -eq $placeholder) { continue }
        foreach ($paragraph in $shape.SelectNodes('./*[local-name()="txBody"]/*[local-name()="p"]')) {
            $line = [Text.StringBuilder]::new()
            foreach ($node in $paragraph.SelectNodes('.//*[local-name()="t" or local-name()="br"]')) {
                if ($node.LocalName -eq 'br') { [void]$line.Append("`n") }
                else { [void]$line.Append($node.InnerText) }
            }
            $paragraphs.Add($line.ToString())
        }
    }
    $text = ([string]::Join("`n", $paragraphs.ToArray()) -replace "`r`n?", "`n").Trim()
    if ($text.Length -eq 0) { return $null }
    return $text
}
function Read-Package([string]$file) {
    $zip = [IO.Compression.ZipFile]::OpenRead($file)
    $media = [Collections.Generic.List[object]]::new()
    $unsupported = [Collections.Generic.List[object]]::new()
    $targets = [Collections.Generic.List[object]]::new()
    $notes = @{}
    try {
        foreach ($entry in $zip.Entries) {
            if ($entry.FullName.EndsWith('.rels')) {
                $rels = Read-Part $zip $entry.FullName
                foreach ($relationship in $rels.DocumentElement.ChildNodes) {
                    if ($relationship.GetAttribute('TargetMode') -eq 'External' -and !$relationship.GetAttribute('Type').EndsWith('/hyperlink')) {
                        $unsupported.Add(@{ slide = ''; reason = ('External rendering relationship is unsupported: ' + $entry.FullName + ' -> ' + $relationship.GetAttribute('Target')) })
                    }
                }
            }
            if ($entry.FullName -match '\.(gif|glb|gltf)$' -or $entry.FullName -match '(^|/)(activeX|embeddings)/') {
                $unsupported.Add(@{ slide = ''; reason = ('Dynamic or externally controlled package content is unsupported: ' + $entry.FullName) })
            }
        }
        $document = Read-Part $zip 'ppt/presentation.xml'
        $rels = Read-Part $zip 'ppt/_rels/presentation.xml.rels'
        $mapping = @{}
        foreach ($relationship in $rels.DocumentElement.ChildNodes) { $mapping[$relationship.GetAttribute('Id')] = $relationship.GetAttribute('Target') }
        $index = 0
        foreach ($slideId in $document.SelectNodes('//*[local-name()="sldIdLst"]/*')) {
            $index++
            $nativeId = [int]$slideId.GetAttribute('id')
            $relationshipId = $slideId.GetAttribute('id', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships')
            $part = Part-Name 'ppt/presentation.xml' $mapping[$relationshipId]
            $slideXml = Read-Part $zip $part
            $entranceClickByShape = @{}
            $animReasonsByShape = @{}
            $mainSeq = $slideXml.SelectSingleNode('//*[local-name()="cTn"][@nodeType="mainSeq"]')
            if ($null -ne $mainSeq) {
                $seqClick = 0
                foreach ($effectNode in $mainSeq.SelectNodes('.//*[local-name()="cTn"][@nodeType="clickEffect" or @nodeType="withEffect" or @nodeType="afterEffect"]')) {
                    if ($effectNode.GetAttribute('nodeType') -eq 'clickEffect') { $seqClick++ }
                    $presetClass = $effectNode.GetAttribute('presetClass')
                    $hasGeometryMotion = $null -ne $effectNode.SelectSingleNode('.//*[local-name()="animMotion" or local-name()="animScale" or local-name()="animRot" or local-name()="anim"]')
                    foreach ($spTarget in $effectNode.SelectNodes('.//*[local-name()="spTgt"][@spid]')) {
                        $spid = [int]$spTarget.GetAttribute('spid')
                        if ($presetClass -eq 'entr') {
                            $prev = $(if ($entranceClickByShape.ContainsKey($spid)) { [int]$entranceClickByShape[$spid] } else { 0 })
                            $entranceClickByShape[$spid] = [Math]::Max($prev, $seqClick)
                        }
                        if ($presetClass -eq 'path' -or ($presetClass -ne 'entr' -and $hasGeometryMotion)) {
                            if (!$animReasonsByShape.ContainsKey($spid)) { $animReasonsByShape[$spid] = [Collections.Generic.List[string]]::new() }
                            $animReasonsByShape[$spid].Add('moving or resized animated target')
                        }
                    }
                }
            }
            foreach ($identity in $slideXml.SelectNodes('//*[local-name()="cNvPr"]')) {
                $spid = [int]$identity.GetAttribute('id')
                $reasons = [Collections.Generic.List[string]]::new()
                if ($identity.GetAttribute('hidden') -in @('1', 'true')) { $reasons.Add('hidden shape') }
                if ($animReasonsByShape.ContainsKey($spid)) { foreach ($reason in $animReasonsByShape[$spid]) { $reasons.Add($reason) } }
                $visibleClick = $(if ($entranceClickByShape.ContainsKey($spid)) { [int]$entranceClickByShape[$spid] } else { 0 })
                $targets.Add(@{ native_id = $nativeId; id = $spid; unsupported = @($reasons.ToArray() | Select-Object -Unique); visible_from_click = $visibleClick })
            }
            $slideRelations = @{}
            $relationPart = ([IO.Path]::GetDirectoryName($part).Replace('\', '/') + '/_rels/' + [IO.Path]::GetFileName($part) + '.rels')
            if ($null -ne $zip.GetEntry($relationPart)) {
                $slideRels = Read-Part $zip $relationPart
                foreach ($relationship in $slideRels.DocumentElement.ChildNodes) { $slideRelations[$relationship.GetAttribute('Id')] = $relationship }
            }
            $slideNotes = Read-SlideNotes $zip $part $slideRelations
            if ($null -ne $slideNotes) { $notes[$nativeId] = $slideNotes }
            foreach ($picture in $slideXml.SelectNodes('//*[local-name()="pic"]')) {
                $video = $picture.SelectSingleNode('.//*[local-name()="videoFile"]')
                $audio = $picture.SelectSingleNode('.//*[local-name()="audioFile"]')
                if ($null -ne $audio) { $unsupported.Add(@{ slide = [string]$nativeId; reason = 'Native audio shapes and recorded narration are unsupported.' }) }
                if ($null -eq $video) { continue }
                $shape = $picture.SelectSingleNode('./*[local-name()="nvPicPr"]/*[local-name()="cNvPr"]')
                $embedded = $picture.SelectSingleNode('.//*[local-name()="media"]')
                $linkId = $video.GetAttribute('link', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships')
                $relation = $slideRelations[$linkId]
                if ($null -eq $relation -or $relation.GetAttribute('TargetMode') -eq 'External') {
                    $unsupported.Add(@{ slide = [string]$nativeId; reason = ('Linked or online video is unsupported: ' + $shape.GetAttribute('name')) }); continue
                }
                $source = Part-Name $part $relation.GetAttribute('Target')
                if ($null -ne $embedded) {
                    $embedId = $embedded.GetAttribute('embed', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships')
                    if (!$embedId -or !$slideRelations.ContainsKey($embedId) -or (Part-Name $part $slideRelations[$embedId].GetAttribute('Target')) -ne $source) {
                        $unsupported.Add(@{ slide = [string]$nativeId; reason = 'Video relationships do not identify one embedded source.' })
                    }
                }
                $transform = $picture.SelectSingleNode('./*[local-name()="spPr"]/*[local-name()="xfrm"]')
                if ($null -ne $transform -and ($transform.HasAttribute('rot') -or $transform.HasAttribute('flipH') -or $transform.HasAttribute('flipV'))) {
                    $unsupported.Add(@{ slide = [string]$nativeId; reason = ('Video rotation and flipping are unsupported: ' + $shape.GetAttribute('name')) })
                }
                $shapeId = [int]$shape.GetAttribute('id')
                $nativeVideo = $slideXml.SelectSingleNode(('//*[local-name()="video"][.//*[local-name()="spTgt"][@spid="' + $shapeId + '"]]'))
                $fullscreen = 0
                if ($null -ne $nativeVideo -and $nativeVideo.GetAttribute('fullScrn') -in @('1', 'true')) { $fullscreen = -1 }
                foreach ($property in $picture.SelectNodes('./*[local-name()="spPr"]/*')) {
                    if ($property.LocalName -notin @('xfrm', 'prstGeom', 'ln', 'effectLst', 'solidFill', 'gradFill', 'noFill')) { $unsupported.Add(@{ slide = [string]$nativeId; reason = ('Unsupported video shape transform or 3D effect: ' + $shape.GetAttribute('name')) }) }
                }
                $media.Add(@{ id = $shape.GetAttribute('name'); native_id = $nativeId; shape = $shapeId; sha256 = (Part-Hash $zip $source); part = $source; fullscreen = $fullscreen })
            }
            if ($null -ne $slideXml.SelectSingleNode('//*[local-name()="sndAc" or local-name()="snd" or local-name()="sndTgt" or local-name()="audio" or local-name()="oleObj" or local-name()="contentPart"]')) {
                $unsupported.Add(@{ slide = [string]$nativeId; reason = 'Native audio, animation or slide sounds, OLE and dynamic content are unsupported.' })
            }
            if ($null -ne $slideXml.SelectSingleNode('//*[local-name()="cmd"]')) {
                $unsupported.Add(@{ slide = [string]$nativeId; reason = 'Command animation behaviors are unsupported.' })
            }
            foreach ($node in $slideXml.SelectNodes('//*[local-name()="cTn"]')) {
                if ($node.HasAttribute('spd') -and $node.GetAttribute('spd') -ne '100000') { $unsupported.Add(@{ slide = [string]$nativeId; reason = 'Native animation or media speed transforms are unsupported.' }) }
                if (($node.HasAttribute('repeatCount') -and $node.GetAttribute('repeatCount') -eq 'indefinite') -or ($node.HasAttribute('repeatDur') -and $node.GetAttribute('repeatDur') -eq 'indefinite')) { $unsupported.Add(@{ slide = [string]$nativeId; reason = 'Unbounded native animation repeats are unsupported.' }) }
            }
        }
        return @{ media = @($media.ToArray()); unsupported = @($unsupported.ToArray()); targets = @($targets.ToArray()); notes = $notes }
    } finally { $zip.Dispose() }
}
function Open-PrivateDeck([bool]$visible) {
    if ([type]::GetTypeFromProgID('PowerPoint.Application') -eq $null) { Fail 'POWERPOINT_DEPENDENCY' 'Install desktop Microsoft PowerPoint and launch it once before using PPTX production.' }
    $before = @{}
    foreach ($process in @(Get-Process -Name POWERPNT -ErrorAction SilentlyContinue)) { $before[$process.Id] = $process.StartTime.ToUniversalTime().Ticks }
    $script:app = New-Object -ComObject PowerPoint.Application
    $processId = [SlideVideo.Native]::WindowProcess([long]$app.HWND)
    $process = [Diagnostics.Process]::GetProcessById($processId)
    $script:createdApplication = !$before.ContainsKey($processId) -or $before[$processId] -ne $process.StartTime.ToUniversalTime().Ticks
    $script:officeProcess = $processId
    $script:presentation = $app.Presentations.Open($privateDeck, 0, 0, $(if ($visible) { -1 } else { 0 }))
    Write-Json 'ownership.json' @{ helper_pid = $PID; helper_started_ticks = ([Diagnostics.Process]::GetCurrentProcess().StartTime.ToUniversalTime().Ticks.ToString()); powerpoint_pid = $processId; powerpoint_started_ticks = $process.StartTime.ToUniversalTime().Ticks.ToString(); application_created = $createdApplication; presentation = $privateDeck }
}
function Find-ShapeById($shapes, [int]$targetId, [bool]$ancestorInvalid = $false) {
    $found = [Collections.Generic.List[object]]::new()
    foreach ($shape in $shapes) {
        $invalid = $ancestorInvalid -or ([int]$shape.Visible -ne -1) -or ([Math]::Abs([double]$shape.Rotation % 360) -gt 0.001) -or ([int]$shape.ThreeD.Visible -ne 0) -or ([int]$shape.HorizontalFlip -ne 0) -or ([int]$shape.VerticalFlip -ne 0)
        if ([int]$shape.Id -eq $targetId) { $found.Add(@{ shape = $shape; invalid = $invalid }) }
        if ([int]$shape.Type -eq 6) {
            foreach ($child in (Find-ShapeById $shape.GroupItems $targetId $invalid)) { $found.Add($child) }
        }
    }
    return @($found.ToArray())
}
function Normalize-NativeText([string]$raw) {
    $chars = [Text.StringBuilder]::new()
    $starts = [Collections.Generic.List[int]]::new()
    $ends = [Collections.Generic.List[int]]::new()
    for ($i = 0; $i -lt $raw.Length; $i++) {
        $ch = $raw[$i]
        if ([char]::IsWhiteSpace($ch)) {
            if ($chars.Length -gt 0) {
                if ($chars[$chars.Length - 1] -ne [char]' ') {
                    [void]$chars.Append(' ')
                    $starts.Add($i)
                    $ends.Add($i + 1)
                } else {
                    $ends[$ends.Count - 1] = $i + 1
                }
            }
        } else {
            [void]$chars.Append($ch)
            $starts.Add($i)
            $ends.Add($i + 1)
        }
    }
    if ($chars.Length -gt 0 -and $chars[$chars.Length - 1] -eq [char]' ') {
        $chars.Length = $chars.Length - 1
        $starts.RemoveAt($starts.Count - 1)
        $ends.RemoveAt($ends.Count - 1)
    }
    return @{ text = $chars.ToString(); starts = $starts; ends = $ends }
}
function Inspect-Shapes([int]$slideId, [double]$slideWidth, [double]$slideHeight, $shapes, $targetsByKey, $effectsByShape, [bool]$ancestorTransformed, [int]$ancestorVisibleFromClick = 0, [string[]]$ancestorAnimReasons = @()) {
    foreach ($shape in $shapes) {
        Check-Cancel
        $shapeId = [int]$shape.Id
        $shapeName = [string]$shape.Name
        $shapeType = [int]$shape.Type
        $reasons = [Collections.Generic.List[string]]::new()
        $animReasons = [Collections.Generic.List[string]]::new()
        $textReasons = [Collections.Generic.List[string]]::new()
        $shapeText = $null
        $bounds = @{ x = 0.0; y = 0.0; width = 0.0; height = 0.0 }
        $visibleFromClick = $ancestorVisibleFromClick
        $isTransformed = $ancestorTransformed
        foreach ($inherited in $ancestorAnimReasons) {
            $reasons.Add($inherited)
            $animReasons.Add($inherited)
        }
        try {
            $targetKey = [string]$slideId + ':' + [string]$shapeId
            $metadata = $(if ($targetsByKey.ContainsKey($targetKey)) { @($targetsByKey[$targetKey].ToArray()) } else { @() })
            if ($metadata.Count -ne 1) { $reasons.Add('shape identity is absent or ambiguous in the original slide package') }
            else {
                foreach ($reason in $metadata[0].unsupported) {
                    $reasons.Add($reason)
                    if ($reason -ne 'hidden shape') { $animReasons.Add($reason) }
                }
                $visibleFromClick = [Math]::Max($visibleFromClick, [int]$metadata[0].visible_from_click)
            }
            if ($ancestorTransformed) { $reasons.Add('ancestor group is hidden, rotated, flipped or three-dimensional') }
            if ([int]$shape.Visible -ne -1) { $reasons.Add('hidden shape'); $isTransformed = $true }
            if ([Math]::Abs([double]$shape.Rotation % 360) -gt 0.001 -or [int]$shape.ThreeD.Visible -ne 0) { $reasons.Add('rotated or three-dimensional shape'); $isTransformed = $true }
            if ([int]$shape.HorizontalFlip -ne 0 -or [int]$shape.VerticalFlip -ne 0) { $reasons.Add('flipped shape'); $isTransformed = $true }
            $bounds = @{ x = [double]$shape.Left / $slideWidth; y = [double]$shape.Top / $slideHeight; width = [double]$shape.Width / $slideWidth; height = [double]$shape.Height / $slideHeight }
            if ($bounds.width -le 0 -or $bounds.height -le 0 -or $bounds.x -lt 0 -or $bounds.y -lt 0 -or $bounds.x + $bounds.width -gt 1.000001 -or $bounds.y + $bounds.height -gt 1.000001) { $reasons.Add('degenerate shape or shape clipped by slide bounds') }
            if ($effectsByShape.ContainsKey($shapeId)) {
                foreach ($effect in $effectsByShape[$shapeId]) {
                    if ([int]$effect.exit -ne 0 -or [int]$effect.trigger -notin @(1, 2, 3) -or [int]$effect.paragraph -gt 0 -or [int]$effect.after_effect -ne 0 -or [double]$effect.repeat_count -lt 0 -or [double]$effect.repeat_count -gt 100 -or [double]$effect.repeat_duration_ms -lt 0) {
                        $reason = 'exited, partial-text, hidden-after-animation or unbounded animated target'
                        $reasons.Add($reason)
                        $animReasons.Add($reason)
                    }
                }
            }
            if ([int]$shape.HasTextFrame -eq -1 -and [int]$shape.TextFrame.HasText -eq -1) {
                $shapeText = (Normalize-NativeText ([string]$shape.TextFrame.TextRange.Text)).text
                if ([int]$shape.TextFrame.Orientation -ne 1) { $textReasons.Add('non-horizontal text orientation') }
                try {
                    if ($null -ne $shape.TextFrame2 -and [int]$shape.TextFrame2.WarpFormat -notin @(0, -2)) { $textReasons.Add('warped WordArt text') }
                } catch {}
            }
        } catch { $reasons.Add('native target geometry is unavailable: ' + $_.Exception.Message) }
        $children = @()
        if ($shapeType -eq 6) {
            $children = @(Inspect-Shapes $slideId $slideWidth $slideHeight $shape.GroupItems $targetsByKey $effectsByShape $isTransformed $visibleFromClick @($animReasons.ToArray() | Select-Object -Unique))
            foreach ($child in $children) {
                $visibleFromClick = [Math]::Max($visibleFromClick, [int]$child.visible_from_click)
                foreach ($childReason in $child.unsupported) {
                    if ($childReason -in @('moving or resized animated target', 'exited, partial-text, hidden-after-animation or unbounded animated target')) {
                        $reasons.Add($childReason)
                    }
                }
            }
        }
        @{ id = $shapeId; name = $shapeName; bounds = $bounds; unsupported = @($reasons.ToArray() | Select-Object -Unique); visible_from_click = $visibleFromClick; text = $shapeText; text_unsupported = @($textReasons.ToArray() | Select-Object -Unique) }
        foreach ($child in $children) { $child }
    }
}
function Inspect-Native($package) {
    $slideWidth = [double]$presentation.PageSetup.SlideWidth
    $slideHeight = [double]$presentation.PageSetup.SlideHeight
    $targetsByKey = @{}
    foreach ($target in $package.targets) {
        $key = [string]$target.native_id + ':' + [string]$target.id
        if (!$targetsByKey.ContainsKey($key)) { $targetsByKey[$key] = [Collections.Generic.List[object]]::new() }
        $targetsByKey[$key].Add($target)
    }
    $slides = [Collections.Generic.List[object]]::new()
    foreach ($slide in $presentation.Slides) {
        Check-Cancel
        $slideId = [int]$slide.SlideID
        $slideName = [string]$slide.Name
        $effects = [Collections.Generic.List[object]]::new()
        $effectsByShape = @{}
        foreach ($effect in $slide.TimeLine.MainSequence) {
            $timing = $effect.Timing
            $effectShapeId = [int]$effect.Shape.Id
            $entry = @{ type = [int]$effect.EffectType; trigger = [int]$timing.TriggerType; duration_ms = [double]$timing.Duration * 1000; delay_ms = [double]$timing.TriggerDelayTime * 1000; repeat_count = [double]$timing.RepeatCount; repeat_duration_ms = [double]$timing.RepeatDuration * 1000; auto_reverse = [int]$timing.AutoReverse; exit = [int]$effect.Exit; shape = $effectShapeId; paragraph = [int]$effect.Paragraph }
            $effects.Add($entry)
            if (!$effectsByShape.ContainsKey($effectShapeId)) { $effectsByShape[$effectShapeId] = [Collections.Generic.List[object]]::new() }
            $effectsByShape[$effectShapeId].Add(@{ trigger = $entry.trigger; repeat_count = $entry.repeat_count; repeat_duration_ms = $entry.repeat_duration_ms; exit = $entry.exit; paragraph = $entry.paragraph; after_effect = [int]$effect.EffectInformation.AfterEffect })
        }
        $shapes = @(Inspect-Shapes $slideId $slideWidth $slideHeight $slide.Shapes $targetsByKey $effectsByShape $false)
        $transitionEffect = [int]$slide.SlideShowTransition.EntryEffect
        $transitionDurationMs = $(if ($transitionEffect -ne 0) { [Math]::Round([double]$slide.SlideShowTransition.Duration * 1000) } else { 0 })
        $slideEntry = @{ id = $slideName; native_id = $slideId; index = [int]$slide.SlideIndex; effects = @($effects.ToArray()); shapes = $shapes; transition = $transitionEffect; transition_duration_ms = $transitionDurationMs; auto_advance = [int]$slide.SlideShowTransition.AdvanceOnTime; hidden = [int]$slide.SlideShowTransition.Hidden; interactive = [int]$slide.TimeLine.InteractiveSequences.Count }
        if ($package.notes.ContainsKey($slideId)) { $slideEntry.notes = $package.notes[$slideId] }
        $slides.Add($slideEntry)
        foreach ($shape in $slide.Shapes) {
            if ([int]$shape.Type -eq 16) {
                $videoShapeId = [int]$shape.Id
                $videoShapeName = [string]$shape.Name
                if ([int]$shape.MediaType -ne 3) { $package.unsupported += @{ slide = $slideName; reason = ('Only native video media shapes are supported: ' + $videoShapeName) }; continue }
                $matches = @($package.media | Where-Object { $_.native_id -eq $slideId -and $_.shape -eq $videoShapeId })
                if ($matches.Count -ne 1) { $package.unsupported += @{ slide = $slideName; reason = ('Cannot identify exact embedded video bytes: ' + $videoShapeName) }; continue }
                $media = $matches[0]
                $media.id = $videoShapeName
                $media.duration_ms = [double]$shape.MediaFormat.Length
                $media.start_ms = [double]$shape.MediaFormat.StartPoint
                $media.end_ms = [double]$shape.MediaFormat.EndPoint
                $media.autoplay = [int]$shape.AnimationSettings.PlaySettings.PlayOnEntry
                $media.loop = [int]$shape.AnimationSettings.PlaySettings.LoopUntilStopped
                $media.rewind = [int]$shape.AnimationSettings.PlaySettings.RewindMovie
                $media.left = [double]$shape.Left / $slideWidth
                $media.top = [double]$shape.Top / $slideHeight
                $media.right = ([double]$shape.Left + $shape.Width) / $slideWidth
                $media.bottom = ([double]$shape.Top + $shape.Height) / $slideHeight
            }
        }
    }
    return @{ version = 1; kind = 'inspection'; deck_sha256 = $job.deck_sha256; width = $slideWidth; height = $slideHeight; slides = @($slides.ToArray()); media = $package.media; unsupported = $package.unsupported; dependencies = (Dependencies) }
}
function Dependencies {
    $office = [Diagnostics.Process]::GetProcessById($officeProcess).MainModule.FileVersionInfo.FileVersion
    return @{ powerpoint = [string]$app.Version; office_build = $office; windows = [Environment]::OSVersion.VersionString; powershell = $PSVersionTable.PSVersion.ToString(); ffmpeg = $script:ffmpegVersion }
}
function Slide-ById([int]$nativeId) { return $presentation.Slides.FindBySlideID($nativeId) }
function Select-Slide([int]$nativeId, [bool]$cut = $false) {
    $slide = Slide-ById $nativeId
    if ($cut) {
        $saved = [int]$slide.SlideShowTransition.EntryEffect
        $slide.SlideShowTransition.EntryEffect = 0
        try { $show.View.GotoSlide([int]$slide.SlideIndex, -1) }
        finally { $slide.SlideShowTransition.EntryEffect = $saved }
    } else {
        $show.View.GotoSlide([int]$slide.SlideIndex, -1)
    }
    if ([int]$show.View.Slide.SlideID -ne $nativeId -or [int]$show.View.GetClickIndex() -ne 0) { Fail 'POWERPOINT_NAVIGATION' ('Native slide did not reset: ' + $nativeId) }
}
function Apply-Operation($operation) {
    if ($operation.type -eq 'slide') { Select-Slide $operation.native_id; $script:activeVisit = [string]$operation.id; $script:activeScene = [string]$operation.scene }
    elseif ($operation.type -eq 'reveal') {
        if ([int]$show.View.Slide.SlideID -ne $operation.native_id) { Fail 'POWERPOINT_NAVIGATION' ('Wrong native slide for reveal ' + $operation.id) }
        $currentClick = [int]$show.View.GetClickIndex()
        $targetClick = [int]$operation.click
        if ($targetClick -eq $currentClick + 1) { $show.View.Next() }
        else { $show.View.GotoClick($targetClick) }
        if ([int]$show.View.Slide.SlideID -ne $operation.native_id -or [int]$show.View.GetClickIndex() -ne $targetClick) { Fail 'POWERPOINT_REVEAL' ('Native click did not execute: ' + $operation.id) }
    } elseif ($operation.type -eq 'play') {
        if ([int]$show.View.Slide.SlideID -ne $operation.native_id) { Fail 'POWERPOINT_MEDIA' ('Wrong native slide for media ' + $operation.id) }
        $player = $show.View.Player([int]$operation.shape)
        $player.Stop()
        $player.CurrentPosition = [int][Math]::Round([double]$operation.trim_start_ms)
        $player.Play()
        return $player
    } else { Fail 'POWERPOINT_PROTOCOL' ('Unknown operation ' + $operation.type) }
}
function Request-Context($request, [bool]$includeClick = $false) {
    $ids = @($request.annotations)
    $prefix = $(if ($ids.Count -eq 1) { 'Annotation ' + $ids[0] } else { 'Annotations ' + ($ids -join ', ') })
    $suffix = $(if ($includeClick) { ', click ' + $request.click } else { '' })
    return ($prefix + ' (' + $request.key + '), slide ' + $request.slide + ', visit ' + $request.visit + $suffix)
}
function Request-Identity($request) {
    return ([string]$request.key + '|' + [string]$request.scene + '|' + [string]$request.slide + '|' + [string]$request.visit + '|' + [string]$request.click + '|' + [string]$request.start_ms + '|' + [string]$request.end_ms)
}
function Prepare-Annotations($catalog) {
    foreach ($request in $job.geometry_requests) {
        $context = Request-Context $request
        $visits = @($job.operations | Where-Object { $_.type -eq 'slide' -and $_.id -eq $request.visit -and $_.native_id -eq $request.native_id -and $_.scene -eq $request.scene })
        if ($visits.Count -ne 1) { Fail 'ANNOTATION_STATE' ($context + ': no unique scheduled slide visit.') }
        if ($request.start_ms -lt $visits[0].at_ms + $visits[0].settle_ms -or $request.end_ms -le $request.start_ms -or $request.end_ms -gt $job.duration_ms) { Fail 'ANNOTATION_INTERVAL' ($context + ': interval is outside settled playback.') }
        $click = 0
        foreach ($operation in $job.operations) {
            if ($operation.type -notin @('slide', 'reveal')) { continue }
            if ($operation.at_ms -le $request.start_ms) {
                if ($operation.type -eq 'slide') { $visit = [string]$operation.id; $click = 0 }
                else { $click = [int]$operation.click }
                if ($operation.at_ms + $operation.settle_ms -gt $request.start_ms) { Fail 'ANNOTATION_INTERVAL' ($context + ': interval starts before a native action settles.') }
            } elseif ($operation.at_ms -lt $request.end_ms) { Fail 'ANNOTATION_INTERVAL' ($context + ': interval crosses a native slide or reveal action.') }
        }
        if ($visit -ne $request.visit -or $click -ne $request.click) { Fail 'ANNOTATION_STATE' ($context + ': resolved click or visit does not match native operations.') }
        if ($request.target.type -eq 'element') { Fail 'ANNOTATION_TARGET' ($context + ': use an existing native shape ID, text target or normalized region; selectors are unsupported.') }
        if ($request.target.type -eq 'shape') {
            $slides = @($catalog.slides | Where-Object { $_.native_id -eq $request.native_id })
            $matches = @($slides[0].shapes | Where-Object { $_.id -eq $request.target.id })
            if ($matches.Count -ne 1) { Fail 'ANNOTATION_TARGET' ($context + ', shape ' + $request.target.id + ': identity is missing or ambiguous.') }
            if ($matches[0].unsupported.Count -gt 0 -or $request.click -lt $matches[0].visible_from_click) { Fail 'ANNOTATION_TARGET' ($context + ', shape ' + $request.target.id + ' (' + $matches[0].name + '): unsupported or hidden target. ' + ($matches[0].unsupported -join '; ')) }
        }
        if ($request.target.type -eq 'text') {
            $needle = (([string]$request.target.text) -replace '\s+', ' ').Trim()
            if ([string]::IsNullOrEmpty($needle)) { Fail 'ANNOTATION_TARGET' ($context + ': empty text target.') }
            $slides = @($catalog.slides | Where-Object { $_.native_id -eq $request.native_id })
            if ($slides.Count -ne 1) { Fail 'ANNOTATION_STATE' ($context + ': slide is missing from native catalog.') }
            $eligibleShapes = @()
            $hasContainer = ($null -ne $request.target.PSObject.Properties['container'] -and $null -ne $request.target.container)
            if ($hasContainer) {
                if ($request.target.container.type -ne 'shape') { Fail 'ANNOTATION_TARGET' ($context + ': PowerPoint text container requires a native shape ID.') }
                $matches = @($slides[0].shapes | Where-Object { $_.id -eq $request.target.container.id })
                if ($matches.Count -ne 1) { Fail 'ANNOTATION_TARGET' ($context + ', shape ' + $request.target.container.id + ': identity is missing or ambiguous.') }
                $allReasons = @($matches[0].unsupported) + @($matches[0].text_unsupported)
                if ($allReasons.Count -gt 0 -or $request.click -lt $matches[0].visible_from_click -or [string]::IsNullOrWhiteSpace([string]$matches[0].text)) {
                    Fail 'ANNOTATION_TARGET' ($context + ', shape ' + $request.target.container.id + ' (' + $matches[0].name + '): unsupported, hidden or textless target. ' + ($allReasons -join '; '))
                }
                $eligibleShapes = @($matches)
            } else {
                $eligibleShapes = @($slides[0].shapes | Where-Object { $_.unsupported.Count -eq 0 -and $_.text_unsupported.Count -eq 0 -and $request.click -ge $_.visible_from_click -and ![string]::IsNullOrWhiteSpace([string]$_.text) })
            }
            $catalogMatches = [Collections.Generic.List[object]]::new()
            foreach ($catShape in $eligibleShapes) {
                $catText = [string]$catShape.text
                $pos = $catText.IndexOf($needle, [StringComparison]::Ordinal)
                while ($pos -ge 0) {
                    $catalogMatches.Add(@{ shape = $catShape; pos = $pos })
                    $pos = $catText.IndexOf($needle, $pos + 1, [StringComparison]::Ordinal)
                }
            }
            if ($catalogMatches.Count -eq 0) {
                $unsupportedTextMatches = $(if (-not $hasContainer) { @($slides[0].shapes | Where-Object { $_.unsupported.Count -eq 0 -and $_.text_unsupported.Count -gt 0 -and $request.click -ge $_.visible_from_click -and ([string]$_.text).IndexOf($needle, [StringComparison]::Ordinal) -ge 0 }) } else { @() })
                if ($unsupportedTextMatches.Count -gt 0) {
                    $u = $unsupportedTextMatches[0]
                    Fail 'ANNOTATION_TARGET' ($context + ', shape ' + $u.id + ' (' + $u.name + '): ' + ($u.text_unsupported -join '; '))
                }
                Fail 'ANNOTATION_TARGET' ($context + ': text "' + $needle + '" was not found in visible supported shapes.')
            }
            $hasOcc = ($null -ne $request.target.PSObject.Properties['occurrence'] -and $null -ne $request.target.occurrence)
            if ((-not $hasOcc) -and $catalogMatches.Count -gt 1) { Fail 'ANNOTATION_TARGET' ($context + ': text "' + $needle + '" matched ' + $catalogMatches.Count + ' times; specify container or occurrence.') }
            $occIndex = $(if ($hasOcc) { [int]$request.target.occurrence - 1 } else { 0 })
            if ($occIndex -lt 0 -or $occIndex -ge $catalogMatches.Count) { Fail 'ANNOTATION_TARGET' ($context + ': text occurrence does not exist.') }
            $chosen = $catalogMatches[$occIndex]
            $resolvedTextTargets[(Request-Identity $request)] = @{ shape_id = [int]$chosen.shape.id; pos = [int]$chosen.pos }
        }
        $annotationMonitors.Add(@{ request = $request; geometry = $null; next_sample_ms = [double]$request.start_ms; complete = $false })
    }
}
function Validate-FragmentBounds($bounds, [string]$context) {
    foreach ($value in $bounds.Values) { if ([double]::IsNaN($value) -or [double]::IsInfinity($value)) { Fail 'ANNOTATION_GEOMETRY' ($context + ': nonfinite bounds.') } }
    if ($bounds.x -lt 0 -or $bounds.y -lt 0 -or $bounds.width -le 0 -or $bounds.height -le 0 -or $bounds.x + $bounds.width -gt 1.000001 -or $bounds.y + $bounds.height -gt 1.000001) { Fail 'ANNOTATION_GEOMETRY' ($context + ': target is degenerate or clipped by the slide.') }
}
function Measure-Annotation($request, [bool]$allowPaused = $false) {
    $context = Request-Context $request $true
    [SlideVideo.Native]::EnsureGeometry($window, $geometry)
    if ($activeVisit -ne $request.visit -or $activeScene -ne $request.scene -or [int]$show.View.Slide.SlideID -ne $request.native_id -or [int]$show.View.GetClickIndex() -ne $request.click -or ([int]$show.View.State -ne 1 -and !($allowPaused -and [int]$show.View.State -eq 2))) { Fail 'ANNOTATION_STATE' ($context + ': actual slideshow state changed.') }
    if ($request.target.type -eq 'slide') { return }
    if ($request.target.type -eq 'region') {
        $bounds = @{ x = [double]$request.target.x; y = [double]$request.target.y; width = [double]$request.target.width; height = [double]$request.target.height }
        Validate-FragmentBounds $bounds $context
        return $bounds
    }
    if ($request.target.type -eq 'shape') {
        $matches = @(Find-ShapeById $show.View.Slide.Shapes ([int]$request.target.id))
        if ($matches.Count -ne 1) { Fail 'ANNOTATION_TARGET' ($context + ', shape ' + $request.target.id + ': actual shape is missing or ambiguous.') }
        $shape = $matches[0].shape
        if ($matches[0].invalid) { Fail 'ANNOTATION_TARGET' ($context + ', shape ' + $request.target.id + ': actual target is hidden or transformed.') }
        $bounds = @{ x = [double]$shape.Left / $presentation.PageSetup.SlideWidth; y = [double]$shape.Top / $presentation.PageSetup.SlideHeight; width = [double]$shape.Width / $presentation.PageSetup.SlideWidth; height = [double]$shape.Height / $presentation.PageSetup.SlideHeight }
        Validate-FragmentBounds $bounds $context
        return $bounds
    }
    if ($request.target.type -eq 'text') {
        $needle = (([string]$request.target.text) -replace '\s+', ' ').Trim()
        if ([string]::IsNullOrEmpty($needle)) { Fail 'ANNOTATION_TARGET' ($context + ': empty text target.') }
        $requestKey = Request-Identity $request
        if (!$resolvedTextTargets.ContainsKey($requestKey)) { Fail 'ANNOTATION_STATE' ($context + ': text target was not prepared against the inspected catalog.') }
        $resolved = $resolvedTextTargets[$requestKey]
        $found = @(Find-ShapeById $show.View.Slide.Shapes ([int]$resolved.shape_id))
        if ($found.Count -ne 1) { Fail 'ANNOTATION_TARGET' ($context + ', shape ' + $resolved.shape_id + ': actual shape is missing or ambiguous.') }
        if ($found[0].invalid) { Fail 'ANNOTATION_TARGET' ($context + ', shape ' + $resolved.shape_id + ': actual target is hidden or transformed.') }
        $cand = $found[0].shape
        if ([int]$cand.HasTextFrame -ne -1 -or [int]$cand.TextFrame.HasText -ne -1) { Fail 'ANNOTATION_TARGET' ($context + ', shape ' + $resolved.shape_id + ': shape has no text.') }
        if ([int]$cand.TextFrame.Orientation -ne 1) { Fail 'ANNOTATION_TARGET' ($context + ', shape ' + $resolved.shape_id + ': non-horizontal text orientation.') }
        try { if ($null -ne $cand.TextFrame2 -and [int]$cand.TextFrame2.WarpFormat -notin @(0, -2)) { Fail 'ANNOTATION_TARGET' ($context + ', shape ' + $resolved.shape_id + ': warped WordArt text.') } } catch {}
        $raw = [string]$cand.TextFrame.TextRange.Text
        $norm = Normalize-NativeText $raw
        $pos = [int]$resolved.pos
        if ($pos -lt 0 -or $pos + $needle.Length -gt $norm.text.Length -or $norm.text.Substring($pos, $needle.Length) -ne $needle) {
            Fail 'ANNOTATION_TARGET' ($context + ', shape ' + $resolved.shape_id + ': actual text changed during slideshow playback.')
        }
        $hasSlice = ($null -ne $request.target.PSObject.Properties['slice'] -and $null -ne $request.target.slice)
        $startNorm = $pos + $(if ($hasSlice) { [int]$request.target.slice.start } else { 0 })
        $endNorm = $pos + $(if ($hasSlice) { [int]$request.target.slice.end } else { $needle.Length })
        while ($startNorm -lt $endNorm -and $norm.text[$startNorm] -eq [char]' ') { $startNorm++ }
        while ($endNorm -gt $startNorm -and $norm.text[$endNorm - 1] -eq [char]' ') { $endNorm-- }
        if ($startNorm -ge $endNorm -or $endNorm -gt $norm.starts.Count) { Fail 'ANNOTATION_TARGET' ($context + ': text slice is empty or out of bounds.') }
        $rawStart0 = [int]$norm.starts[$startNorm]
        $rawEnd0 = [int]$norm.ends[$endNorm - 1]
        $tr = $cand.TextFrame.TextRange
        $slideWidth = [double]$presentation.PageSetup.SlideWidth
        $slideHeight = [double]$presentation.PageSetup.SlideHeight
        $fragments = [Collections.Generic.List[object]]::new()
        $lineCount = [int]$tr.Lines().Count
        if ($lineCount -le 0) {
            $sub = $tr.Characters($rawStart0 + 1, $rawEnd0 - $rawStart0)
            $b = @{ x = [double]$sub.BoundLeft / $slideWidth; y = [double]$sub.BoundTop / $slideHeight; width = [double]$sub.BoundWidth / $slideWidth; height = [double]$sub.BoundHeight / $slideHeight }
            Validate-FragmentBounds $b $context
            $fragments.Add($b)
        } else {
            for ($lineIdx = 1; $lineIdx -le $lineCount; $lineIdx++) {
                $lineRange = $tr.Lines($lineIdx)
                $lineStart0 = [int]$lineRange.Start - 1
                $lineEnd0 = $lineStart0 + [int]$lineRange.Length
                $segStart0 = [Math]::Max($rawStart0, $lineStart0)
                $segEnd0 = [Math]::Min($rawEnd0, $lineEnd0)
                while ($segStart0 -lt $segEnd0 -and [char]::IsWhiteSpace($raw[$segStart0])) { $segStart0++ }
                while ($segEnd0 -gt $segStart0 -and [char]::IsWhiteSpace($raw[$segEnd0 - 1])) { $segEnd0-- }
                if ($segEnd0 -gt $segStart0) {
                    $sub = $tr.Characters($segStart0 + 1, $segEnd0 - $segStart0)
                    $b = @{ x = [double]$sub.BoundLeft / $slideWidth; y = [double]$sub.BoundTop / $slideHeight; width = [double]$sub.BoundWidth / $slideWidth; height = [double]$sub.BoundHeight / $slideHeight }
                    Validate-FragmentBounds $b $context
                    $fragments.Add($b)
                }
            }
        }
        if ($fragments.Count -eq 0) { Fail 'ANNOTATION_GEOMETRY' ($context + ': text range produced no visible fragments.') }
        return @($fragments.ToArray())
    }
    Fail 'ANNOTATION_TARGET' ($context + ': unsupported target type ' + $request.target.type)
}
function Check-Annotations {
    foreach ($monitor in $annotationMonitors) {
        if ($monitor.complete) { continue }
        $request = $monitor.request
        $context = Request-Context $request $true
        if ($null -eq $monitor.geometry -and $request.start_ms -ge $annotationStartBeforeMs) { continue }
        $now = Schedule-Now
        if ($now -lt $monitor.next_sample_ms -and $now -lt $request.end_ms) { continue }
        if ($null -eq $monitor.geometry -and $now -ge $request.end_ms) { Fail 'ANNOTATION_INTERVAL' ($context + ': native playback missed the entire interval.') }
        $fragments = @(Measure-Annotation $request)
        $observed = Schedule-Now
        if ($null -eq $monitor.geometry) {
            if ($observed -ge $request.end_ms) { Fail 'ANNOTATION_INTERVAL' ($context + ': initial measurement completed after the interval.') }
            if ($observed - $request.start_ms -gt 100) { Fail 'ANNOTATION_INTERVAL' ($context + ': initial native measurement exceeded the interval boundary by 100 ms.') }
            $monitor.geometry = @{ key = [string]$request.key; target = $request.target; scene = [string]$request.scene; slide = [string]$request.slide; visit = [string]$request.visit; click = [int]$request.click; start_ms = $request.start_ms; end_ms = $request.end_ms; observed_start_ms = $observed; observed_end_ms = $observed; viewport = @{ width = [int]$job.output.width; height = [int]$job.output.height }; content = @{ x = $outputContent.x; y = $outputContent.y; width = $outputContent.width; height = $outputContent.height }; fragments = @($fragments); samples = 1 }
            $annotationGeometry.Add($monitor.geometry)
        } else {
            if ($fragments.Count -ne $monitor.geometry.fragments.Count) { Fail 'ANNOTATION_MOVING_TARGET' ($context + ': fragment count changed during its native interval.') }
            for ($fragmentIndex = 0; $fragmentIndex -lt $fragments.Count; $fragmentIndex++) {
                foreach ($coord in @('x', 'y', 'width', 'height')) {
                    $pixels = $(if ($coord -in @('x', 'width')) { $outputContent.width } else { $outputContent.height })
                    if ([Math]::Abs($fragments[$fragmentIndex][$coord] - $monitor.geometry.fragments[$fragmentIndex][$coord]) * $pixels -gt 0.5) { Fail 'ANNOTATION_MOVING_TARGET' ($context + ': target moved during its native interval.') }
                }
            }
            $monitor.geometry.samples++
            $monitor.geometry.observed_end_ms = $observed
        }
        $monitor.next_sample_ms = [Math]::Min($observed + 50, [double]$request.end_ms)
        if ($now -ge $request.end_ms) {
            if ($observed - $request.end_ms -gt 100) { Fail 'ANNOTATION_INTERVAL' ($context + ': final native measurement exceeded the interval boundary by 100 ms.') }
            $monitor.complete = $true
        }
    }
}
function Check-Media {
    $now = Schedule-Now
    foreach ($monitor in @($activeMedia.ToArray())) {
        $position = [double]$monitor.player.CurrentPosition
        $state = [int]$monitor.player.State
        if ($position -gt $monitor.last_position + 1) { $monitor.last_position = $position; $monitor.advanced_at = $now }
        $trimStart = [double]$monitor.operation.trim_start_ms
        $trimEnd = [double]$monitor.operation.trim_end_ms
        $elapsed = $now - $monitor.operation.at_ms
        $expected = $trimStart + $elapsed
        $isTrimmedEnd = $trimEnd -lt ([double]$monitor.operation.source_duration_ms - 50)
        if ($isTrimmedEnd -and ($now -ge $monitor.operation.end_ms -or ($position -gt $trimStart + 1 -and $position -ge $trimEnd - 30))) {
            $monitor.player.Pause()
            $events.Add(@{ id = ($monitor.operation.id + ':ended'); type = 'media-ended'; scheduled_ms = $monitor.operation.end_ms; observed_ms = $now; media_ms = $position })
            [void]$activeMedia.Remove($monitor)
        } elseif ($state -in @($ppPaused, $ppStopped) -and $expected -ge $trimEnd - 200 -and $monitor.last_position -ge $trimEnd - 200) {
            $events.Add(@{ id = ($monitor.operation.id + ':ended'); type = 'media-ended'; scheduled_ms = $monitor.operation.end_ms; observed_ms = $now; media_ms = $monitor.last_position })
            [void]$activeMedia.Remove($monitor)
        } elseif ($now -gt $monitor.operation.end_ms + 250 -or ($elapsed -gt 300 -and [Math]::Abs($position - $expected) -gt 200) -or ($now - $monitor.advanced_at -gt 250) -or ($elapsed -gt 150 -and $state -ne $ppPlaying)) {
            Fail 'POWERPOINT_MEDIA_STALL' ('Native media stalled: ' + $monitor.operation.id + ', expected ' + [int]$expected + ' ms, observed ' + $position + ' ms, state ' + $state)
        }
    }
}
function Wait-MediaCompletion {
    Check-Media
    foreach ($monitor in @($activeMedia.ToArray())) {
        if ($monitor.last_position -lt [double]$monitor.operation.trim_end_ms - 200) {
            Fail 'POWERPOINT_MEDIA_STALL' ('Native media is not within completion tolerance at the action boundary: ' + $monitor.operation.id)
        }
    }
    while ($activeMedia.Count -gt 0) {
        Wait-Until ($clock.Elapsed.TotalMilliseconds + 5)
        Check-Media
    }
}
function New-Marker([string]$color) {
    $slide = $presentation.Slides.Add($presentation.Slides.Count + 1, 12)
    $slide.Name = 'slidevideo-marker-' + $color.TrimStart('#')
    $slide.FollowMasterBackground = 0
    $slide.DisplayMasterShapes = 0
    $slide.Background.Fill.Solid()
    $red = [Convert]::ToInt32($color.Substring(1, 2), 16)
    $green = [Convert]::ToInt32($color.Substring(3, 2), 16)
    $blue = [Convert]::ToInt32($color.Substring(5, 2), 16)
    $slide.Background.Fill.ForeColor.RGB = $red + ($green -shl 8) + ($blue -shl 16)
    $slide.SlideShowTransition.EntryEffect = 0
    $slide.SlideShowTransition.AdvanceOnTime = 0
    return [int]$slide.SlideIndex
}
function Show-Marker([string]$color) {
    Check-Cancel
    $lower = $clock.Elapsed.TotalMilliseconds
    $show.View.GotoSlide([int]$markerSlides[$color], -1)
    $deadline = $lower + 5000
    do {
        Check-Cancel
        $painted = [SlideVideo.Native]::ColorPresent($window, $geometry, $color)
        $upper = $clock.Elapsed.TotalMilliseconds
        if (!$painted) { Start-Sleep -Milliseconds 1 }
    } while (!$painted -and $upper -lt $deadline)
    if (!$painted) { Fail 'POWERPOINT_MARKER' ('The audience marker did not paint: ' + $color) }
    $measured = [SlideVideo.Native]::Measure($window, $color, $deckAspect)
    if ($measured.left -ne $geometry.left -or $measured.top -ne $geometry.top -or $measured.width -ne $geometry.width -or $measured.height -ne $geometry.height) { Fail 'POWERPOINT_GEOMETRY' 'The actual audience rectangle changed.' }
    $markers.Add(@{ color = $color; observed_ms = $lower; rendered_by_ms = $upper; paint_interval_ms = $upper - $lower })
    Wait-Until ($upper + 350)
}
function Save-Reference([string]$label) {
    $raw = Join-Path $directory ($label + '-native.png')
    $file = Join-Path $directory ($label + '.png')
    [SlideVideo.Native]::Save($window, $geometry, $raw, $geometry.width, $geometry.height)
    $process = [Diagnostics.Process]::new()
    $process.StartInfo = [Diagnostics.ProcessStartInfo]::new($ffmpeg, ('-v error -xerror -i "' + $raw + '" -vf "' + $scaleFilter + '" -frames:v 1 "' + $file + '"'))
    $process.StartInfo.UseShellExecute = $false
    $process.StartInfo.CreateNoWindow = $true
    $process.StartInfo.RedirectStandardError = $true
    [void]$process.Start()
    $diagnostic = $process.StandardError.ReadToEndAsync()
    if (!$process.WaitForExit(30000)) { $process.Kill(); Fail 'POWERPOINT_REFERENCE' 'Native reference scaling timed out.' }
    if ($process.ExitCode -ne 0) { Fail 'POWERPOINT_REFERENCE' $diagnostic.GetAwaiter().GetResult() }
    $process.Dispose()
    return $file
}
function Rehearse {
    Select-Slide $job.operations[0].native_id $true
    Wait-Until ($clock.Elapsed.TotalMilliseconds + [Math]::Max(300, [double]$job.operations[0].settle_ms + 200))
    $number = 0
    foreach ($operation in $job.operations) {
        Check-Cancel
        $number++
        if ($number -eq 1 -and $operation.type -eq 'slide' -and $operation.at_ms -eq 0) { continue }
        $before = Save-Reference ('reference-' + $number + '-before')
        $exclude = @($job.media | Where-Object { $_.native_id -eq [int]$show.View.Slide.SlideID } | ForEach-Object { @{ left = $_.left; top = $_.top; right = $_.right; bottom = $_.bottom } })
        $player = Apply-Operation $operation
        if ($operation.type -eq 'play') {
            $player.Pause()
            $trimStart = [double]$operation.trim_start_ms
            $trimEnd = [double]$operation.trim_end_ms
            $clipDuration = $trimEnd - $trimStart
            $offsets = @(500, 1500 | Where-Object { $_ -lt $clipDuration })
            if ($offsets.Count -eq 0) { $offsets = @($clipDuration / 2) }
            foreach ($offset in $offsets) {
                $samplePos = [int][Math]::Round($trimStart + $offset)
                $player.CurrentPosition = $samplePos
                Wait-Until ($clock.Elapsed.TotalMilliseconds + 250)
                if ([Math]::Abs([double]$player.CurrentPosition - $samplePos) -gt $operation.frame_period_ms) { Fail 'POWERPOINT_REFERENCE' ('Native video seek is unbounded: ' + $operation.id) }
                $after = Save-Reference ('reference-' + $number + '-sample-' + [int]$offset)
                $references.Add(@{ id = ($operation.id.Replace(':', '-') + '-' + [int]$offset); expected_ms = $operation.at_ms + $offset; before = $before; after = $after; mode = 'sample'; frame_period_ms = $operation.frame_period_ms })
            }
            $player.CurrentPosition = [int][Math]::Max($trimStart, $trimEnd - $operation.frame_period_ms)
            Wait-Until ($clock.Elapsed.TotalMilliseconds + 200)
            $player.Pause()
        } elseif ($operation.at_ms -gt 0) {
            Wait-Until ($clock.Elapsed.TotalMilliseconds + $operation.settle_ms + 200)
            $after = Save-Reference ('reference-' + $number + '-after')
            $references.Add(@{ id = $operation.id.Replace(':', '-'); expected_ms = $operation.at_ms; before = $before; after = $after; mode = 'transition'; frame_period_ms = 0; settle_ms = $operation.settle_ms; exclude = $exclude })
        }
    }
    foreach ($slide in $presentation.Slides) { foreach ($shape in $slide.Shapes) { if ([int]$shape.Type -eq 16) { try { $show.View.Player([int]$shape.Id).Stop() } catch {} } } }
    Write-Json 'references.json' @{ version = 1; references = @($references.ToArray()) }
}
function Wait-ShowView([double]$deadline) {
    $lastError = ''
    do {
        Check-Cancel
        try {
            if ($null -eq $script:show) { $script:show = $presentation.SlideShowWindow }
            $view = $script:show.View
            if ($null -ne $view) { return [int]$view.State }
        } catch {
            $lastError = $_.Exception.Message
        }
        try {
            if ($null -ne $presentation.SlideShowWindow) { $script:show = $presentation.SlideShowWindow }
        } catch {}
        Start-Sleep -Milliseconds 20
    } while ($clock.Elapsed.TotalMilliseconds -lt $deadline)
    if ($lastError) { Fail 'POWERPOINT_WINDOW' ('The slideshow view did not initialize: ' + $lastError) }
    Fail 'POWERPOINT_WINDOW' 'The slideshow view did not initialize.'
}
function Stop-Recorder {
    if ($null -eq $recorder) { return }
    if (!$recorder.HasExited) {
        try { $recorder.StandardInput.WriteLine('q'); $recorder.StandardInput.Flush() } catch { $cleanup.Add('Could not send graceful stop to the owned FFmpeg recorder.') }
        if (!$recorder.WaitForExit(10000)) { $recorder.Kill(); [void]$recorder.WaitForExit(5000); $cleanup.Add('The owned FFmpeg recorder required termination after its finalization timeout.') }
    }
    if ($null -ne $recorderError) { [IO.File]::WriteAllText((Join-Path $directory 'ffmpeg.log'), $recorderError.GetAwaiter().GetResult(), $utf8) }
}

try {
    [void][IO.Directory]::CreateDirectory($directory)
    if ($job.version -ne 1 -or $job.mode -notin @('inspect', 'record', 'preview')) { Fail 'POWERPOINT_PROTOCOL' 'Unsupported native worker request.' }
    Add-Type -AssemblyName System.Drawing
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    Add-Type -Path (Join-Path $PSScriptRoot 'Native.cs') -ReferencedAssemblies System.Drawing
    [void][SlideVideo.Native]::SetProcessDPIAware()
    $parentStartedTicks = [Diagnostics.Process]::GetProcessById([int]$job.parent_pid).StartTime.ToUniversalTime().Ticks
    Check-Cancel
    $mutex = [Threading.Mutex]::new($false, 'Local\SlideVideo.NativePowerPoint')
    try { $locked = $mutex.WaitOne(0) } catch [Threading.AbandonedMutexException] { $locked = $true }
    if (!$locked) { Fail 'POWERPOINT_BUSY' 'Another native PowerPoint inspection, preview or recording owns this desktop session.' }
    if ($job.mode -eq 'record') {
        $ffmpeg = [string]$job.ffmpeg
        if (!(Test-Path -LiteralPath $ffmpeg -PathType Leaf) -or !(Test-Path -LiteralPath $job.ffprobe -PathType Leaf)) {
            Fail 'POWERPOINT_DEPENDENCY' 'Install FFmpeg with gdigrab and ffprobe, then run slidevideo setup.'
        }
        $versionInfo = & $ffmpeg -version
        if ($LASTEXITCODE -ne 0) { Fail 'POWERPOINT_DEPENDENCY' 'FFmpeg did not report its version.' }
        $script:ffmpegVersion = [string]$versionInfo[0]
    }
    if ((File-Hash $job.deck) -ne $job.deck_sha256) { Fail 'POWERPOINT_SOURCE_CHANGED' 'The presentation changed after inspection. Start a new run.' }
    $privateDeck = Join-Path $directory ('slidevideo-' + [Guid]::NewGuid().ToString('N') + '.pptx')
    Copy-Item -LiteralPath $job.deck -Destination $privateDeck
    if ((File-Hash $privateDeck) -ne $job.deck_sha256) { Fail 'POWERPOINT_SOURCE_CHANGED' 'The private deck copy does not match the inspected input.' }
    $package = Read-Package $privateDeck
    Open-PrivateDeck ($job.mode -ne 'inspect')
    if ((File-Hash $job.deck) -ne $job.deck_sha256) { Fail 'POWERPOINT_SOURCE_CHANGED' 'The source presentation changed while PowerPoint opened its private copy.' }
    if ($job.mode -eq 'inspect') { $result = Inspect-Native $package }
    else {
        if ($job.geometry_requests.Count -gt 0) { Prepare-Annotations (Inspect-Native $package) }
        foreach ($media in $job.media) {
            $matches = @($package.media | Where-Object { $_.native_id -eq $media.native_id -and $_.shape -eq $media.shape -and $_.id -eq $media.id -and $_.sha256 -eq $media.sha256 })
            if ($matches.Count -ne 1 -or (File-Hash $media.src) -ne $media.sha256) { Fail 'MEDIA_SOURCE_MISMATCH' ('Native video bytes no longer match ' + $media.id) }
        }
        foreach ($media in $package.media) {
            $slide = Slide-ById $media.native_id
            $shape = @($slide.Shapes | Where-Object { $_.Id -eq $media.shape })[0]
            $shape.MediaFormat.Volume = 0
        }
        $deckAspect = [double]$presentation.PageSetup.SlideWidth / $presentation.PageSetup.SlideHeight
        if ($job.mode -eq 'preview') {
            . (Join-Path $PSScriptRoot 'preview.ps1')
            Run-Preview
            return
        }
        $markerSlides = @{}
        foreach ($color in @('#202020', '#ff00ff', '#00ffff', '#ffff00', '#00ff00', '#ff0000', '#0000ff')) { $markerSlides[$color] = New-Marker $color }
        $presentation.SlideShowSettings.ShowType = 2
        $presentation.SlideShowSettings.AdvanceMode = 1
        $presentation.SlideShowSettings.ShowWithNarration = 0
        $presentation.SlideShowSettings.StartingSlide = 1
        $presentation.SlideShowSettings.EndingSlide = $presentation.Slides.Count
        $presentation.SlideShowSettings.RangeType = 1
        $editorWindow = [long]$app.HWND
        $script:show = $presentation.SlideShowSettings.Run()
        $deadline = $clock.Elapsed.TotalMilliseconds + 10000
        do { Check-Cancel; $window = [SlideVideo.Native]::FindShow($officeProcess, [IO.Path]::GetFileNameWithoutExtension($privateDeck), $editorWindow); if ($window -eq 0) { Start-Sleep -Milliseconds 20 } } while ($window -eq 0 -and $clock.Elapsed.TotalMilliseconds -lt $deadline)
        if ($window -eq 0) { Fail 'POWERPOINT_WINDOW' 'Cannot identify one audience window owned by the private deck.' }
        $initialViewState = Wait-ShowView ($clock.Elapsed.TotalMilliseconds + 10000)
        $show.View.State = 1
        $show.View.AcceleratorsEnabled = 0
        $windowMode = [SlideVideo.Native]::PlaceForAudience($window, [int]$job.output.width, [int]$job.output.height, $deckAspect, $true, $true)
        $show.View.GotoSlide([int]$markerSlides['#ff00ff'], -1)
        Write-Json 'window.json' @{ hwnd = $window.ToString(); editor_hwnd = $editorWindow.ToString(); description = [SlideVideo.Native]::Describe($window); mode = $windowMode; initial_state = $initialViewState; state = [int]$show.View.State; slide_id = [int]$show.View.Slide.SlideID; marker_slide_id = [int]$presentation.Slides.Item([int]$markerSlides['#ff00ff']).SlideID; marker_rgb = [int]$show.View.Slide.Background.Fill.ForeColor.RGB; follows_master = [int]$show.View.Slide.FollowMasterBackground }
        $geometry = $null
        $deadline = $clock.Elapsed.TotalMilliseconds + 5000
        do {
            Check-Cancel
            try { $geometry = [SlideVideo.Native]::Measure($window, '#ff00ff', $deckAspect) }
            catch {
                if ($clock.Elapsed.TotalMilliseconds -ge $deadline) {
                    [SlideVideo.Native]::SaveWindow($window, (Join-Path $directory 'failure-window.png'))
                    [SlideVideo.Native]::SaveDesktopWindow($window, (Join-Path $directory 'failure-desktop.png'))
                    Fail 'POWERPOINT_GEOMETRY' ('The audience marker did not establish a crop: ' + $_.Exception.Message)
                }
                Start-Sleep -Milliseconds 20
            }
        } while ($null -eq $geometry)
        $scaleFilter = ('scale=' + $job.output.width + ':' + $job.output.height + ':force_original_aspect_ratio=decrease:flags=bicubic,pad=' + $job.output.width + ':' + $job.output.height + ':(ow-iw)/2:(oh-ih)/2,setsar=1')
        $outputContent = [SlideVideo.Native]::OutputContent($geometry, [int]$job.output.width, [int]$job.output.height)
        if ($job.geometry_requests.Count -gt 0) { $scaleFilter = ('scale=' + $outputContent.width + ':' + $outputContent.height + ':flags=bicubic,format=rgb24,pad=' + $job.output.width + ':' + $job.output.height + ':' + $outputContent.x + ':' + $outputContent.y + ',setsar=1') }
        $captureFilter = ('crop=' + $geometry.width + ':' + $geometry.height + ':' + $geometry.left + ':' + $geometry.top + ':exact=1,' + $scaleFilter)
        Write-Json 'geometry.json' @{ version = 1; hwnd = $window.ToString(); mode = $windowMode; rectangle = $geometry; output_content = $outputContent; scale_x = [double]$outputContent.width / $geometry.width; scale_y = [double]$outputContent.height / $geometry.height; deck_aspect = $deckAspect; requested = $job.output; filter = $captureFilter }
        if ($job.verify_timing) { Rehearse }
        $firstOperation = $job.operations[0]
        if ($firstOperation.type -ne 'slide' -or $firstOperation.at_ms -ne 0) { Fail 'POWERPOINT_PROTOCOL' 'The native schedule must initialize a slide at time zero.' }
        Select-Slide $firstOperation.native_id $true
        $firstOnsetMatchesYellow = [SlideVideo.Native]::ColorPresent($window, $geometry, '#ffff00')
        Wait-Until ($clock.Elapsed.TotalMilliseconds + 200)
        $firstReadback = [SlideVideo.Native]::Readback($window, $geometry)
        $deadline = $clock.Elapsed.TotalMilliseconds + [Math]::Max(5000, [double]$firstOperation.settle_ms + 3000)
        do {
            Wait-Until ($clock.Elapsed.TotalMilliseconds + 30)
            $nextReadback = [SlideVideo.Native]::Readback($window, $geometry)
            $stable = $firstReadback -eq $nextReadback
            $firstReadback = $nextReadback
        } while (!$stable -and $clock.Elapsed.TotalMilliseconds -lt $deadline)
        if (!$stable) { Fail 'POWERPOINT_READINESS' 'The initial native slide did not reach a stable startup state.' }
        $show.View.GotoSlide([int]$markerSlides['#202020'], -1)
        Wait-Until ($clock.Elapsed.TotalMilliseconds + 300)
        if (![SlideVideo.Native]::ColorPresent($window, $geometry, '#202020')) {
            [SlideVideo.Native]::SaveWindow($window, (Join-Path $directory 'failure-neutral.png'))
            Write-Json 'neutral-state.json' @{ state = [int]$show.View.State; slide_id = [int]$show.View.Slide.SlideID; rgb = [int]$show.View.Slide.Background.Fill.ForeColor.RGB; range = [int]$presentation.SlideShowSettings.RangeType }
            Fail 'POWERPOINT_MARKER' 'The neutral frame did not paint before recording.'
        }
        Write-Json 'prepared.json' @{ version = 1; status = 'ready'; dependencies = (Dependencies) }
        $deadline = $clock.Elapsed.TotalMilliseconds + 120000
        while (!(Test-Path -LiteralPath (Join-Path $directory 'start'))) { Check-Cancel; if ($clock.Elapsed.TotalMilliseconds -gt $deadline) { Fail 'POWERPOINT_TIMEOUT' 'The CLI did not start the prepared native session.' }; Start-Sleep -Milliseconds 20 }
        $file = Join-Path $directory 'native.mp4'
        $progress = Join-Path $directory 'ffmpeg-progress.txt'
        $arguments = ('-y -v warning -xerror -stats_period 0.1 -f gdigrab -draw_mouse 0 -framerate ' + $job.output.fps + ' -i hwnd=' + $window + ' -an -vf "' + $captureFilter + '" -c:v libx264 -preset ultrafast -crf 18 -pix_fmt yuv420p -progress "' + $progress + '" "' + $file + '"')
        $script:recorder = [Diagnostics.Process]::new()
        $recorder.StartInfo = [Diagnostics.ProcessStartInfo]::new($ffmpeg, $arguments)
        $recorder.StartInfo.UseShellExecute = $false
        $recorder.StartInfo.CreateNoWindow = $true
        $recorder.StartInfo.RedirectStandardInput = $true
        $recorder.StartInfo.RedirectStandardError = $true
        [void]$recorder.Start()
        $script:recorderError = $recorder.StandardError.ReadToEndAsync()
        Write-Json 'recorder.json' @{ pid = $recorder.Id; started_ticks = $recorder.StartTime.ToUniversalTime().Ticks.ToString(); process_name = $recorder.ProcessName; executable = $ffmpeg; file = $file }
        $deadline = $clock.Elapsed.TotalMilliseconds + 15000
        $recording = $false
        while (!$recording) {
            Check-Cancel
            if ($recorder.HasExited) { Fail 'POWERPOINT_CAPTURE' 'FFmpeg exited before recording readiness. See ffmpeg.log.' }
            if (Test-Path -LiteralPath $progress) {
                $stream = [IO.File]::Open($progress, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::ReadWrite)
                $reader = [IO.StreamReader]::new($stream)
                try { $recording = $reader.ReadToEnd() -match '(?m)^frame=[1-9][0-9]*\s*$' }
                finally { $reader.Dispose() }
            }
            if ($clock.Elapsed.TotalMilliseconds -gt $deadline) { Fail 'POWERPOINT_CAPTURE' 'FFmpeg did not encode a startup frame within 15 seconds.' }
            if (!$recording) { Start-Sleep -Milliseconds 20 }
        }
        Wait-Until ($clock.Elapsed.TotalMilliseconds + 200)
        Show-Marker '#ff00ff'
        if ($job.verify_timing) { Show-Marker '#00ffff' }
        Show-Marker '#ffff00'
        $markerReadback = $(if ([double]$firstOperation.settle_ms -gt 0) { [SlideVideo.Native]::Readback($window, $geometry) } else { '' })
        $initialLower = $clock.Elapsed.TotalMilliseconds
        Select-Slide $firstOperation.native_id $true
        $deadline = $clock.Elapsed.TotalMilliseconds + [Math]::Max(5000, [double]$firstOperation.settle_ms + 3000)
        do {
            Check-Cancel
            $currentReadback = [SlideVideo.Native]::Readback($window, $geometry)
            $ready = $(if ([double]$firstOperation.settle_ms -gt 0) { $firstOnsetMatchesYellow -or ($currentReadback -ne $markerReadback) } else { $currentReadback -eq $firstReadback })
            if (!$ready) { Start-Sleep -Milliseconds 1 }
        } while (!$ready -and $clock.Elapsed.TotalMilliseconds -lt $deadline)
        if (!$ready) { Fail 'POWERPOINT_READINESS' 'The actual audience pixels did not transition to the initialized first-slide state.' }
        $script:origin = $clock.Elapsed.TotalMilliseconds
        $startupMethod = $(if ([double]$firstOperation.settle_ms -gt 0) { 'native target state and first-slide entry onset readback' } else { 'native target state and matching physical audience readback' })
        Write-Json 'startup.json' @{ version = 1; native_id = $firstOperation.native_id; readback_sha256 = $firstReadback; navigation_started_ms = $initialLower - $origin; initialized_by_ms = 0; method = $startupMethod }
        foreach ($marker in $markers) { $marker.observed_ms -= $origin; $marker.rendered_by_ms -= $origin }
        $script:activeVisit = [string]$firstOperation.id
        $script:activeScene = [string]$firstOperation.scene
        $script:skippedMs = 0.0
        $script:nextSkipIndex = 0
        $appliedSkips.Clear()
        $script:plannedSkips = $(if (!$job.verify_timing -and $null -ne $job.PSObject.Properties['static_skips'] -and $null -ne $job.static_skips) { @($job.static_skips) } else { @() })
        $script:collectAnnotations = $job.geometry_requests.Count -gt 0
        $initial = $true
        for ($operationIndex = 0; $operationIndex -lt $job.operations.Count; $operationIndex++) {
            $operation = $job.operations[$operationIndex]
            $script:annotationStartBeforeMs = [double]$operation.at_ms
            Wait-UntilSchedule ([double]$operation.at_ms)
            Check-Media
            if (!$initial -and $operation.type -in @('slide', 'play')) { Wait-MediaCompletion }
            [SlideVideo.Native]::EnsureGeometry($window, $geometry)
            if ($initial) { $player = $null; $now = 0.0; $initial = $false }
            else { $player = Apply-Operation $operation; $now = Schedule-Now }
            $entry = @{ id = $operation.id; type = $operation.type; scheduled_ms = $operation.at_ms; observed_ms = $now }
            if ($operation.type -eq 'play') {
                $entry.media_ms = [double]$player.CurrentPosition
                $activeMedia.Add(@{ operation = $operation; player = $player; last_position = $entry.media_ms; advanced_at = $now })
            }
            $events.Add($entry)
            Write-Json 'events.json' @{ version = 1; events = @($events.ToArray()); markers = @($markers.ToArray()); failure = $null }
            if ($job.verify_timing -and $now - $operation.at_ms -gt 100) { Fail 'POWERPOINT_LATE_ACTION' ('Native action exceeded 100 ms: ' + $operation.id) }
            if ($operationIndex + 1 -eq $job.operations.Count -or $job.operations[$operationIndex + 1].at_ms -gt $operation.at_ms) {
                $script:annotationStartBeforeMs = [double]::PositiveInfinity
                Check-Annotations
            }
        }
        Wait-UntilSchedule ([double]$job.duration_ms)
        Check-Annotations
        if (@($annotationMonitors | Where-Object { !$_.complete }).Count -gt 0) { Fail 'ANNOTATION_GEOMETRY' 'Native playback did not complete every annotation interval.' }
        $script:collectAnnotations = $false
        Write-Json 'annotation-geometry.json' @{ version = 1; geometry = @($annotationGeometry.ToArray()); failure = $null }
        Wait-MediaCompletion
        if ($job.verify_timing) { Show-Marker '#00ff00'; Show-Marker '#ff0000'; Show-Marker '#0000ff'; foreach ($marker in @($markers.ToArray() | Select-Object -Skip 3)) { $marker.observed_ms -= $origin; $marker.rendered_by_ms -= $origin } }
        else {
            [SlideVideo.Native]::EnsureGeometry($window, $geometry)
            $show.View.GotoSlide([int]$markerSlides['#00ff00'], -1)
            Wait-Until ($clock.Elapsed.TotalMilliseconds + 100)
            $finalGeometry = [SlideVideo.Native]::Measure($window, '#00ff00', $deckAspect)
            if ($finalGeometry.left -ne $geometry.left -or $finalGeometry.top -ne $geometry.top -or $finalGeometry.width -ne $geometry.width -or $finalGeometry.height -ne $geometry.height) { Fail 'POWERPOINT_GEOMETRY' 'The final audience rectangle changed.' }
        }
        Wait-Until ($clock.Elapsed.TotalMilliseconds + 200)
        Stop-Recorder
        if ($recorder.ExitCode -ne 0) { Fail 'POWERPOINT_CAPTURE' ('FFmpeg exited ' + $recorder.ExitCode + '. See ffmpeg.log.') }
        $result = @{ version = 1; kind = 'recording'; file = $file; events = @($events.ToArray()); markers = @($markers.ToArray()); references = @($references.ToArray()); annotation_geometry = @($annotationGeometry.ToArray()); applied_skips = @($appliedSkips.ToArray()); dependencies = (Dependencies) }
    }
} catch {
    $message = $_.Exception.Message
    $code = 'POWERPOINT_NATIVE'
    if ($message -match '^([A-Z_]+): (.*)$') { $code = $Matches[1]; $message = $Matches[2] }
    $failure = @{ code = $code; message = $message; detail = $_.ToString(); location = $_.ScriptStackTrace }
} finally {
    try { Stop-Recorder } catch { $cleanup.Add('Recorder cleanup failed: ' + $_.Exception.Message) }
    foreach ($monitor in @($activeMedia.ToArray())) { try { $monitor.player.Stop() } catch { $cleanup.Add('Owned native media did not stop: ' + $_.Exception.Message) } }
    if ($null -ne $show) { try { $show.View.Exit() } catch { $cleanup.Add('The owned slideshow did not close: ' + $_.Exception.Message) } }
    if ($null -ne $presentation) { try { $presentation.Saved = -1; $presentation.Close() } catch { $cleanup.Add('The private presentation did not close: ' + $_.Exception.Message) } }
    if ($null -ne $app) {
        try { if ($createdApplication -and $app.Presentations.Count -eq 0) { $app.Quit() } }
        catch { $cleanup.Add('The native application was preserved because its ownership or presentation inventory could not be confirmed: ' + $_.Exception.Message) }
        try { [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($app) } catch { $cleanup.Add('The COM application reference did not release.') }
    }
    try { Write-Json 'events.json' @{ version = 1; events = @($events.ToArray()); markers = @($markers.ToArray()); failure = $failure } } catch {}
    try { Write-Json 'annotation-geometry.json' @{ version = 1; geometry = @($annotationGeometry.ToArray()); intervals = @($annotationMonitors | ForEach-Object { @{ key = $_.request.key; annotations = @($_.request.annotations); start_ms = $_.request.start_ms; end_ms = $_.request.end_ms; complete = $_.complete } }); failure = $failure } } catch {}
    try { Write-Json 'cleanup.json' @{ version = 1; gaps = @($cleanup.ToArray()); application_created = $createdApplication } } catch {}
    if ($locked) { $mutex.ReleaseMutex() }
    if ($null -ne $mutex) { $mutex.Dispose() }
}
if ($null -ne $failure) { Write-Json 'failure.json' $failure; exit 1 }
Write-Json 'result.json' $result
exit 0
