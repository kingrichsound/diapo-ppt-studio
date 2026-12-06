param([switch]$Cleanup)
$ErrorActionPreference = 'Stop'

function Release-Com($Object) {
    if ($null -ne $Object) {
        [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($Object)
    }
}

if ($Cleanup) {
    $active = $null
    $documents = $null
    try {
        try {
            $active = [Runtime.InteropServices.Marshal]::GetActiveObject('PowerPoint.Application')
        } catch [Runtime.InteropServices.COMException] {
            return
        }
        $documents = $active.Presentations
        for ($i = $documents.Count; $i -ge 1; $i--) {
            $document = $null
            try {
                $document = $documents.Item($i)
                if ($document.FullName -ceq $env:AGY_PPT_INPUT -and $document.ReadOnly -eq -1) {
                    $document.Close()
                    break
                }
            } finally {
                Release-Com $document
            }
        }
    } finally {
        Release-Com $documents
        Release-Com $active
    }
    return
}

$app = $null
$presentations = $null
$presentation = $null
$pageSetup = $null
$slides = $null
$ownedCopy = $false

try {
    $app = New-Object -ComObject PowerPoint.Application
    $presentations = $app.Presentations

    $msoTrue = -1
    $msoFalse = 0
    $presentation = $presentations.Open2007(
        $env:AGY_PPT_INPUT, $msoTrue, $msoFalse, $msoFalse, $msoFalse
    )
    $ownedCopy = $presentation.FullName -ceq $env:AGY_PPT_INPUT
    if (-not $ownedCopy -or $presentation.ReadOnly -ne $msoTrue) {
        throw 'PowerPoint did not return the unique read-only copy.'
    }
    $width = [int]$env:AGY_PPT_WIDTH
    $pageSetup = $presentation.PageSetup
    $height = [Math]::Max(1, [Math]::Round($width * $pageSetup.SlideHeight / $pageSetup.SlideWidth))
    $slides = $presentation.Slides
    $count = $slides.Count
    if ($count -ne [int]$env:AGY_PPT_COUNT) {
        throw "PowerPoint slide count $count differs from the OPC slide list ($env:AGY_PPT_COUNT)."
    }

    $selected = $null
    if ($env:AGY_PPT_SLIDES) {
        $selected = New-Object 'System.Collections.Generic.HashSet[int]'
        foreach ($token in ($env:AGY_PPT_SLIDES -split ',')) {
            if ($token.Trim()) {
                [void]$selected.Add([int]$token.Trim())
            }
        }
    }

    $morphs = 0
    for ($i = 1; $i -le $count; $i++) {
        $slide = $null
        $transition = $null
        try {
            $slide = $slides.Item($i)
            $transition = $slide.SlideShowTransition
            if ($transition.EntryEffect -in @(3954, 3955, 3956)) { $morphs++ }
            if ($null -eq $selected -or $selected.Contains($i)) {
                $destination = Join-Path $env:AGY_PPT_PREVIEW ('slide-{0:D2}.png' -f $i)
                $slide.Export($destination, 'PNG', $width, $height)
            }
        } finally {
            Release-Com $transition
            Release-Com $slide
        }
    }
} finally {
    try {
        if ($ownedCopy) {
            # Close only the object returned by Open2007 for the unique copy.
            $presentation.Close()
        }
    } finally {
        Release-Com $slides
        Release-Com $pageSetup
        Release-Com $presentation
        Release-Com $presentations
        Release-Com $app
    }
}
@{
    slides = $count
    morphTransitions = $morphs
    widthPx = $width
    heightPx = $height
} | ConvertTo-Json -Compress
