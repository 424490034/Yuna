try {
    $powerpoint = New-Object -ComObject PowerPoint.Application
    $presentation = $powerpoint.ActivePresentation
    $currentSlideIndex = $presentation.SlideShowWindow.View.CurrentShowPosition
    Write-Output $currentSlideIndex
} catch {
    Write-Error "Failed to get current slide index in PowerPoint: $_"
}
