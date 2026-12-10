$ErrorActionPreference = 'Stop'
$ppt = $null
$deck = $null
$createdApplication = @(Get-Process POWERPNT -ErrorAction SilentlyContinue).Count -eq 0
function Add-Text($slide, [string]$text, [single]$left, [single]$top, [single]$width, [single]$height, [single]$size) {
    $shape = $slide.Shapes.AddTextbox(1, $left, $top, $width, $height)
    $shape.TextFrame.TextRange.Text = $text
    $shape.TextFrame.TextRange.Font.Name = 'Aptos'
    $shape.TextFrame.TextRange.Font.Size = $size
    $shape.TextFrame.TextRange.Font.Color.RGB = 0xF5F2EC
    return $shape
}
try {
    $ppt = New-Object -ComObject PowerPoint.Application
    $deck = $ppt.Presentations.Add(0)
    $deck.PageSetup.SlideWidth = 960
    $deck.PageSetup.SlideHeight = 540
    foreach ($name in @('overview', 'details', 'clip')) {
        $slide = $deck.Slides.Add($deck.Slides.Count + 1, 12)
        $slide.Name = $name
        $slide.FollowMasterBackground = 0
        $slide.Background.Fill.Solid()
        $slide.Background.Fill.ForeColor.RGB = 0x302218
        $slide.SlideShowTransition.EntryEffect = 0
        $slide.SlideShowTransition.AdvanceOnTime = 0
    }
    $slide = $deck.Slides.Item(1)
    [void](Add-Text $slide 'SLIDEVIDEO / NATIVE POWERPOINT' 64 64 840 40 18)
    [void](Add-Text $slide 'Slides and narration, together.' 64 170 820 160 52)
    [void](Add-Text $slide 'An authored PPTX. A shared storyboard. One CLI.' 64 420 820 56 23)
    $slide = $deck.Slides.Item(2)
    [void](Add-Text $slide 'A reveal at the authored cue.' 64 70 820 100 44)
    [void](Add-Text $slide 'The narration continues across the slide change.' 64 210 820 80 26)
    $benefit = Add-Text $slide 'Native PowerPoint animates this text.' 64 340 820 100 32
    $benefit.Name = 'benefit'
    $effect = $slide.TimeLine.MainSequence.AddEffect($benefit, 10, 0, 1)
    $effect.Timing.Duration = 0.3
    $slide = $deck.Slides.Item(3)
    [void](Add-Text $slide 'A native clip, then a closing thought.' 64 40 850 70 34)
    $clip = $slide.Shapes.AddMediaObject2((Resolve-Path (Join-Path $PSScriptRoot '../slidev/public/clip.mp4')).Path, 0, -1, 180, 145, 600, 337.5)
    $clip.Name = 'demo-clip'
    $clip.AnimationSettings.PlaySettings.PlayOnEntry = 0
    $clip.AnimationSettings.PlaySettings.LoopUntilStopped = 0
    $clip.AnimationSettings.PlaySettings.RewindMovie = 0
    $deck.SaveAs((Join-Path $PSScriptRoot 'slides.pptx'), 24)
    [ordered]@{ deck = (Join-Path $PSScriptRoot 'slides.pptx'); slides = $deck.Slides.Count; reveal = 'native fade'; media = 'embedded demo-clip' } | ConvertTo-Json
} finally {
    if ($null -ne $deck) { $deck.Close() }
    if ($null -ne $ppt) {
        if ($createdApplication -and $ppt.Presentations.Count -eq 0) { $ppt.Quit() }
        [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($ppt)
    }
}
