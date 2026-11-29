param(
    [Parameter(Mandatory)]
    [ipaddress] $ListenAddress,
    [ValidateRange(1, 65535)]
    [int] $Port = 5152
)

$ErrorActionPreference = 'Stop'
$taskName = 'SudokuSolver'
$ruleName = 'SudokuSolver-LAN'
$installation = Join-Path $env:ProgramData 'SudokuSolver'
$nodeExe = (Get-Command node.exe -ErrorAction Stop).Source
$nodeVersion = & $nodeExe --version
if ([version]($nodeVersion -replace '^v', '') -lt [version]'22.13.0') {
    throw 'Install Node.js 22.13 or newer before running this installer.'
}
if ($ListenAddress.AddressFamily -ne [System.Net.Sockets.AddressFamily]::InterNetwork -or
    -not (Get-NetIPAddress -AddressFamily IPv4 -IPAddress $ListenAddress.IPAddressToString -ErrorAction SilentlyContinue)) {
    throw 'ListenAddress must be an IPv4 address assigned to this server.'
}
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = [Security.Principal.WindowsPrincipal]::new($identity)
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw 'Run this installer from an administrator PowerShell window.'
}
$oldTask = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
if ($oldTask -and $oldTask.State -eq 'Running') {
    Stop-ScheduledTask -TaskName $taskName
}
if (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue) {
    throw "TCP port $Port is in use. Choose a different port."
}
New-Item -ItemType Directory -Path $installation -Force | Out-Null
$data = Join-Path $installation 'data'
New-Item -ItemType Directory -Path $data -Force | Out-Null
icacls.exe $data /grant '*S-1-5-19:(OI)(CI)M' | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Could not grant the Sudoku task write access to its save directory.' }
foreach ($file in 'server.mjs','api.mjs','solver.js','app.js','index.html','style.css') {
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot $file) -Destination $installation -Force
}
$address = $ListenAddress.IPAddressToString
$server = Join-Path $installation 'server.mjs'
$nodePath = $nodeExe.Replace("'", "''")
$serverPath = $server.Replace("'", "''")
$command = '$env:SUDOKU_HOST = ''{0}''; $env:SUDOKU_PORT = ''{1}''; & ''{2}'' ''{3}''' -f $address, $Port, $nodePath, $serverPath
$encodedCommand = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($command))
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -NonInteractive -EncodedCommand $encodedCommand"
$trigger = New-ScheduledTaskTrigger -AtStartup
$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
$taskPrincipal = New-ScheduledTaskPrincipal -UserId 'NT AUTHORITY\LOCAL SERVICE' -LogonType ServiceAccount
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $taskPrincipal -Settings $settings -Force | Out-Null
if (Get-NetFirewallRule -Name $ruleName -ErrorAction SilentlyContinue) {
    Set-NetFirewallRule -Name $ruleName -Enabled True -Profile Domain,Private -Direction Inbound -Action Allow -Protocol TCP -LocalAddress $address -LocalPort $Port -RemoteAddress LocalSubnet
} else {
    New-NetFirewallRule -Name $ruleName -DisplayName 'Sudoku Solver (LAN)' -Profile Domain,Private -Direction Inbound -Action Allow -Protocol TCP -LocalAddress $address -LocalPort $Port -RemoteAddress LocalSubnet | Out-Null
}
Start-ScheduledTask -TaskName $taskName
$uri = "http://${address}:${Port}"
for ($attempt = 0; $attempt -lt 10; $attempt++) {
    try {
        Invoke-RestMethod -Uri "$uri/api/techniques" -TimeoutSec 2 | Out-Null
        Write-Output "Sudoku is running at $uri"
        return
    } catch {
        Start-Sleep -Seconds 1
    }
}
throw "The Sudoku task was registered, but $uri did not respond."
