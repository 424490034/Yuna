try {
    $powerpoint = New-Object -ComObject PowerPoint.Application
    $presentation = $powerpoint.ActivePresentation
    $presentation.SlideShowWindow.View.Next()
} catch {
    Write-Error "Failed to move to next animation in PowerPoint: $_"
}
