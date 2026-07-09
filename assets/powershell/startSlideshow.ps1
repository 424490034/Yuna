try {
    $powerpoint = New-Object -ComObject PowerPoint.Application
    $presentation = $powerpoint.ActivePresentation
    $presentation.SlideShowSettings.Run()
} catch {
    Write-Error "Failed to start slideshow in PowerPoint: $_"
}
