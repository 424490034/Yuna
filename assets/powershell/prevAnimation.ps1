try {
    $powerpoint = New-Object -ComObject PowerPoint.Application
    $presentation = $powerpoint.ActivePresentation
    $presentation.SlideShowWindow.View.Previous()
} catch {
    Write-Error "Failed to move to previous animation in PowerPoint: $_"
}
