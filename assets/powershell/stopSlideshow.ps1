try {
    $powerpoint = New-Object -ComObject PowerPoint.Application
    $presentation = $powerpoint.ActivePresentation
    $presentation.SlideShowWindow.View.Exit()
} catch {
    Write-Error "Failed to stop slideshow in PowerPoint: $_"
}
