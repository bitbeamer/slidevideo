function Run-Preview {
    $presentation.SlideShowSettings.ShowType = 2
    $presentation.SlideShowSettings.AdvanceMode = 1
    $presentation.SlideShowSettings.ShowWithNarration = 0
    $presentation.SlideShowSettings.StartingSlide = 1
    $presentation.SlideShowSettings.EndingSlide = $presentation.Slides.Count
    $presentation.SlideShowSettings.RangeType = 1
    $editorWindow = [long]$app.HWND
    $script:show = $presentation.SlideShowSettings.Run()
    $deadline = $clock.Elapsed.TotalMilliseconds + 10000
    do {
        Check-Cancel
        $script:window = [SlideVideo.Native]::FindShow($officeProcess, [IO.Path]::GetFileNameWithoutExtension($privateDeck), $editorWindow)
        if ($window -eq 0) { Start-Sleep -Milliseconds 20 }
    } while ($window -eq 0 -and $clock.Elapsed.TotalMilliseconds -lt $deadline)
    if ($window -eq 0) { Fail 'POWERPOINT_WINDOW' 'Cannot identify the slideshow owned by the private preview deck.' }
    [void](Wait-ShowView ($clock.Elapsed.TotalMilliseconds + 10000))
    $show.View.AcceleratorsEnabled = 0
    [void][SlideVideo.Native]::PlaceForAudience($window, [int]$job.output.width, [int]$job.output.height, $deckAspect, $false, $false)
    $first = $job.operations[0]
    if ($first.type -ne 'slide' -or $first.at_ms -ne 0) { Fail 'POWERPOINT_PROTOCOL' 'The preview schedule must initialize a slide at time zero.' }
    Apply-Operation $first
    $show.View.State = 2
    $deadline = $clock.Elapsed.TotalMilliseconds + 5000
    do {
        Check-Cancel
        try { $script:geometry = [SlideVideo.Native]::PreviewContent($window, $deckAspect) }
        catch { if ($clock.Elapsed.TotalMilliseconds -gt $deadline) { Fail 'POWERPOINT_GEOMETRY' $_.Exception.Message }; Start-Sleep -Milliseconds 20 }
    } while ($null -eq $geometry)
    $previewViewportWidth = [int]$job.output.width
    $previewViewportHeight = [int]$job.output.height
    $previewContent = [SlideVideo.Native]::OutputContent($geometry, $previewViewportWidth, $previewViewportHeight)
    $previewClock = [Diagnostics.Stopwatch]::new()
    $clockOffsetMs = 0.0
    $status = 'paused'
    $nextOperation = 1
    [Console]::InputEncoding = $utf8
    [Console]::OutputEncoding = $utf8
    [SlideVideo.PreviewInput]::Start()
    Write-Json 'prepared.json' @{ version = 1; status = 'ready'; dependencies = (Dependencies) }
    while ($true) {
        Check-Cancel
        $line = [SlideVideo.PreviewInput]::Next()
        $action = ''
        if ($null -ne $line) {
            $command = $line | ConvertFrom-Json
            $action = $command.command
        }
        if ($action -eq 'restart' -or ($action -eq 'play' -and $status -eq 'ended')) {
            foreach ($monitor in $activeMedia) { $monitor.player.Stop() }
            $activeMedia.Clear()
            $show.View.State = 1
            Apply-Operation $first
            $clockOffsetMs = 0.0
            $previewClock.Restart()
            $nextOperation = 1
            $status = 'playing'
        } elseif ($action -eq 'seek') {
            $targetMs = [Math]::Max(0.0, [Math]::Min([double]$command.position_ms, [double]$job.duration_ms))
            $wasPlaying = ($status -eq 'playing' -and $targetMs -lt [double]$job.duration_ms)
            foreach ($monitor in $activeMedia) { $monitor.player.Stop() }
            $activeMedia.Clear()
            $show.View.State = 1
            $targetSlideOp = $first
            $targetRevealOp = $null
            foreach ($op in $job.operations) {
                if ([double]$op.at_ms -gt $targetMs) { break }
                if ($op.type -eq 'slide') { $targetSlideOp = $op; $targetRevealOp = $null }
                elseif ($op.type -eq 'reveal') { $targetRevealOp = $op }
            }
            Select-Slide $targetSlideOp.native_id $true
            $script:activeVisit = [string]$targetSlideOp.id
            $script:activeScene = [string]$targetSlideOp.scene
            if ($null -ne $targetRevealOp) {
                if ([int]$show.View.Slide.SlideID -ne $targetRevealOp.native_id) { Fail 'POWERPOINT_NAVIGATION' ('Wrong native slide for reveal ' + $targetRevealOp.id) }
                $targetClick = [int]$targetRevealOp.click
                $show.View.GotoClick($targetClick)
                if ([int]$show.View.Slide.SlideID -ne $targetRevealOp.native_id -or [int]$show.View.GetClickIndex() -ne $targetClick) { Fail 'POWERPOINT_REVEAL' ('Native click did not execute: ' + $targetRevealOp.id) }
            } else {
                $slideObj = Slide-ById $targetSlideOp.native_id
                $hasAutoEntry = $false
                foreach ($eff in $slideObj.TimeLine.MainSequence) {
                    $trig = [int]$eff.Timing.TriggerType
                    if ($trig -eq 1) { break }
                    if ($trig -in @(2, 3)) { $hasAutoEntry = $true; break }
                }
                if ($hasAutoEntry -and [double]$targetSlideOp.settle_ms -gt 0) {
                    $settleWait = [Math]::Min([double]$targetSlideOp.settle_ms + 50.0, [Math]::Max(0.0, $targetMs - [double]$targetSlideOp.at_ms) + 50.0)
                    $settleDeadline = $clock.Elapsed.TotalMilliseconds + $settleWait
                    while ($clock.Elapsed.TotalMilliseconds -lt $settleDeadline) {
                        Check-Cancel
                        Start-Sleep -Milliseconds ([Math]::Min(20, [Math]::Max(1, [int]($settleDeadline - $clock.Elapsed.TotalMilliseconds))))
                    }
                }
            }
            if (-not $wasPlaying) { Start-Sleep -Milliseconds 30 }
            foreach ($op in $job.operations) {
                if ($op.type -ne 'play') { continue }
                if ([double]$op.at_ms -le $targetMs -and $targetMs -lt [double]$op.end_ms) {
                    $player = $show.View.Player([int]$op.shape)
                    $player.Stop()
                    $player.CurrentPosition = [int][Math]::Round([double]$op.trim_start_ms + ($targetMs - [double]$op.at_ms))
                    $player.Play()
                    if (-not $wasPlaying) { $player.Pause() }
                    $activeMedia.Add(@{ operation = $op; player = $player })
                }
            }
            $nextOperation = 0
            while ($nextOperation -lt $job.operations.Count -and [double]$job.operations[$nextOperation].at_ms -le $targetMs) { $nextOperation++ }
            $clockOffsetMs = $targetMs
            if ($targetMs -ge [double]$job.duration_ms) {
                $previewClock.Reset()
                $show.View.State = 2
                $status = 'ended'
            } elseif ($wasPlaying) {
                $previewClock.Restart()
                $status = 'playing'
            } else {
                $previewClock.Reset()
                $show.View.State = 2
                $status = 'paused'
            }
        } elseif ($action -eq 'play' -and $status -eq 'paused') {
            $show.View.State = 1
            foreach ($monitor in $activeMedia) { $monitor.player.Play() }
            $previewClock.Start()
            $status = 'playing'
        } elseif ($action -eq 'pause' -and $status -eq 'playing') {
            $previewClock.Stop()
            $show.View.State = 2
            foreach ($monitor in $activeMedia) { $monitor.player.Pause() }
            $status = 'paused'
        }
        $position = [Math]::Min($clockOffsetMs + $previewClock.Elapsed.TotalMilliseconds, [double]$job.duration_ms)
        foreach ($monitor in @($activeMedia.ToArray())) {
            if ($monitor.operation.end_ms -le $position) { $monitor.player.Pause(); [void]$activeMedia.Remove($monitor) }
        }
        if ($nextOperation -lt $job.operations.Count -and $job.operations[$nextOperation].at_ms -le $position) {
            $show.View.State = 1
            while ($nextOperation -lt $job.operations.Count -and $job.operations[$nextOperation].at_ms -le $position) {
                $operation = $job.operations[$nextOperation]
                $player = Apply-Operation $operation
                if ($operation.type -eq 'play') {
                    $activeMedia.Add(@{ operation = $operation; player = $player })
                    if ($status -eq 'paused') { $player.Pause() }
                }
                $nextOperation++
            }
            if ($status -eq 'paused') { $show.View.State = 2 }
        }
        if ($status -eq 'playing' -and $position -ge $job.duration_ms) {
            $previewClock.Stop()
            $show.View.State = 2
            $status = 'ended'
        }
        if ($null -eq $line) { Start-Sleep -Milliseconds 10; continue }
        $targets = @(
            foreach ($request in $job.geometry_requests) {
                if ($position -ge $request.start_ms -and $position -lt $request.end_ms) {
                    @{ key = [string]$request.key; fragments = @(Measure-Annotation $request $true) }
                }
            }
        )
        $state = @{ position_ms = $position; status = $status; duration_ms = $job.duration_ms; targets = @($targets); viewport = @{ width = $previewViewportWidth; height = $previewViewportHeight }; content = @{ x = $previewContent.x; y = $previewContent.y; width = $previewContent.width; height = $previewContent.height } }
        if ($action -eq 'frame') { $state.image = [SlideVideo.Native]::PreviewJpeg($window, $geometry, $previewViewportWidth, $previewViewportHeight) }
        [Console]::WriteLine('SLIDEVIDEO_PREVIEW ' + (ConvertTo-Json -InputObject @{ id = $command.id; state = $state } -Depth 30 -Compress))
        [Console]::Out.Flush()
    }
}
