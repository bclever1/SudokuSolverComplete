param(
    [ValidateRange(5, 86400)] [int] $IntervalSeconds = 60,
    [switch] $Once,
    [switch] $VerifyOnly
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$repo = Split-Path -Parent $PSScriptRoot
$target = 'Administrator@192.168.50.200'
$live = 'http://192.168.50.200:5152'
$files = 'Install-Sudoku.ps1', 'server.mjs', 'api.mjs', 'solver.js', 'app.js', 'index.html', 'style.css'

function Invoke-Checked {
    param([string] $Program, [string[]] $Arguments)
    & $Program @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Program exited with code $LASTEXITCODE." }
}

function Test-Sudoku {
    param([string] $Base, [string] $Source)
    $techniques = Invoke-RestMethod "$Base/api/techniques" -TimeoutSec 5
    if ('naked-single' -notin $techniques.id) { throw "Invalid technique list at $Base." }
    $body = @{
        grid = '530070000600195000098000060800060003400803001700020006060000280000419005000080079'
        technique = 'naked-single'
        action = 'apply'
    } | ConvertTo-Json
    $step = Invoke-RestMethod "$Base/api/step" -Method Post -ContentType application/json -Body $body -TimeoutSec 5
    if ($step.step.placement.index -ne 40 -or $step.step.placement.digit -ne 5) {
        throw "Unexpected example deduction at $Base."
    }
    $save = Invoke-RestMethod "$Base/api/save" -TimeoutSec 5
    if ($save.PSObject.Properties.Name -notcontains 'game') { throw "Invalid save response at $Base." }
    foreach ($asset in 'index.html', 'app.js', 'solver.js', 'style.css') {
        $response = Invoke-WebRequest "$Base/$asset" -UseBasicParsing -TimeoutSec 5
        $response.RawContentStream.Position = 0
        $actual = (Get-FileHash -InputStream $response.RawContentStream).Hash
        if ($actual -ne (Get-FileHash -LiteralPath (Join-Path $Source $asset)).Hash) {
            throw "$asset at $Base differs from the candidate commit."
        }
    }
}

function Test-Candidate {
    param([string] $Source, [string] $Scratch)
    $listener = [System.Net.Sockets.TcpListener]::new([ipaddress]::Loopback, 0)
    $listener.Start()
    try { $port = $listener.LocalEndpoint.Port } finally { $listener.Stop() }
    $start = [System.Diagnostics.ProcessStartInfo]::new()
    $start.FileName = (Get-Command node.exe).Source
    $start.WorkingDirectory = $Source
    $start.Arguments = 'server.mjs'
    $start.UseShellExecute = $false
    $start.CreateNoWindow = $true
    $start.EnvironmentVariables['SUDOKU_HOST'] = '127.0.0.1'
    $start.EnvironmentVariables['SUDOKU_PORT'] = [string] $port
    $start.EnvironmentVariables['SUDOKU_DATA'] = Join-Path $Scratch 'data'
    $process = [System.Diagnostics.Process]::Start($start)
    try {
        $base = "http://127.0.0.1:$port"
        for ($attempt = 0; $attempt -lt 20; $attempt++) {
            if ($process.HasExited) { throw "Candidate server exited with code $($process.ExitCode)." }
            try {
                Invoke-RestMethod "$base/api/techniques" -TimeoutSec 1 | Out-Null
                break
            } catch {
                if ($attempt -eq 19) { throw }
                Start-Sleep -Milliseconds 250
            }
        }
        Test-Sudoku $base $Source
    } finally {
        if (-not $process.HasExited) {
            $process.Kill()
            $process.WaitForExit()
        }
        $process.Dispose()
    }
}

function Deploy-Candidate {
    param([string] $Source)
    $stage = 'SudokuWeb-deploy-' + [guid]::NewGuid().ToString('N')
    $remote = @'
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$stage = Join-Path $env:USERPROFILE 'STAGE'
try {
    & (Join-Path $stage 'Install-Sudoku.ps1') -ListenAddress 192.168.50.200
} finally {
    foreach ($name in 'Install-Sudoku.ps1','server.mjs','api.mjs','solver.js','app.js','index.html','style.css') {
        $file = Join-Path $stage $name
        if (Test-Path -LiteralPath $file) { Remove-Item -LiteralPath $file -Force }
    }
    [System.IO.Directory]::Delete($stage)
}
'@
    $encoded = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($remote.Replace('STAGE', $stage)))
    Invoke-Checked scp @('-B', '-r', $Source, ('{0}:{1}' -f $target, $stage))
    Invoke-Checked ssh @('-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', $target,
        'powershell.exe', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', $encoded)
    Test-Sudoku $live $Source
}

$gitDir = Invoke-Checked git @('-C', $repo, 'rev-parse', '--absolute-git-dir')
$deployment = Join-Path $gitDir 'karpov-sudoku.deployed'
$watchRef = 'refs/sudoku-watch/karpov'
$lock = [System.IO.File]::Open("$deployment.lock", 'OpenOrCreate', 'ReadWrite', 'None')
try {
    do {
        try {
            Invoke-Checked git @('-C', $repo, 'fetch', '--no-tags', '--no-write-fetch-head', 'origin',
                ('+refs/heads/sudoku-web:{0}' -f $watchRef))
            $commit = Invoke-Checked git @('-C', $repo, 'rev-parse', $watchRef)
            $previous = if (Test-Path -LiteralPath $deployment) { Get-Content -LiteralPath $deployment }
            if ($VerifyOnly -or $commit -ne $previous) {
                $scratch = Join-Path ([System.IO.Path]::GetTempPath()) ('sudoku-watch-' + [guid]::NewGuid().ToString('N'))
                New-Item -ItemType Directory -Path $scratch | Out-Null
                try {
                    $archive = Join-Path $scratch 'candidate.zip'
                    Invoke-Checked git (@('-C', $repo, 'archive', '--format=zip', "--output=$archive",
                        "$($commit):SudokuWeb", '--') + $files)
                    $source = Join-Path $scratch 'SudokuWeb'
                    Expand-Archive -LiteralPath $archive -DestinationPath $source
                    Test-Candidate $source $scratch
                    Write-Output "Verified $commit locally."
                    if (-not $VerifyOnly) {
                        Deploy-Candidate $source
                        Set-Content -LiteralPath $deployment -Value $commit -Encoding Ascii
                        Write-Output "Deployed and verified $commit at $live."
                    }
                } finally {
                    if ([System.IO.Path]::GetFullPath($scratch) -eq (Resolve-Path -LiteralPath $scratch).Path) {
                        Remove-Item -LiteralPath $scratch -Recurse -Force
                    }
                }
            }
        } catch {
            if ($Once -or $VerifyOnly) { throw }
            Write-Warning "Sudoku update failed: $($_.Exception.Message) Retrying after $IntervalSeconds seconds."
        }
        if (-not ($Once -or $VerifyOnly)) { Start-Sleep -Seconds $IntervalSeconds }
    } while (-not ($Once -or $VerifyOnly))
} finally {
    $lock.Dispose()
}
