param (
    [int]$slideIndex
)

try {
    $powerpoint = New-Object -ComObject PowerPoint.Application
    $presentation = $powerpoint.ActivePresentation
    $presentation.SlideShowWindow.View.GotoSlide($slideIndex)
} catch {
    Write-Error "Failed to go to slide in PowerPoint: $_"
}
