param([int[]]$Ports = @(8080, 8081, 8090, 8091, 8092))

$ExeNames = @("Hchimao Studio.exe", "Hchimao Studio web.exe", "HchimaoStudio.exe")
$ProcStems = @("Hchimao Studio", "Hchimao Studio web", "HchimaoStudio")

function Get-Targets {
    $list = @()
    try {
        $list += Get-CimInstance Win32_Process |
            Where-Object {
                ($ExeNames -contains $_.Name) -or
                ($_.Name -eq "python.exe" -and ($_.CommandLine -like "*webui.py*" -or $_.CommandLine -like "*web_launcher.py*"))
            } |
            Select-Object -ExpandProperty ProcessId
    } catch {}
    foreach ($p in $Ports) {
        try {
            foreach ($c in Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction Stop) {
                $pr = Get-Process -Id $c.OwningProcess -ErrorAction SilentlyContinue
                if ($pr -and ($pr.ProcessName -like "python*" -or ($ProcStems -contains $pr.ProcessName))) {
                    $list += $c.OwningProcess
                }
            }
        } catch {}
    }
    return ($list | Where-Object { $_ } | Sort-Object -Unique)
}

$stuck = @()
for ($round = 1; $round -le 2; $round++) {
    $targets = Get-Targets
    if (-not $targets) { break }
    foreach ($procId in $targets) {
        & taskkill.exe /PID $procId /T /F *> $null
        if ($LASTEXITCODE -eq 0) {
            Write-Host ("  [Stopped] PID " + $procId)
        } elseif ($round -eq 2) {
            Write-Host ("  [Skipped] PID " + $procId + " (requires elevated prompt)")
            $stuck += $procId
        }
    }
    Start-Sleep -Milliseconds 600
}

$left = Get-Targets
if (-not $left -and $stuck.Count -eq 0) { Write-Host "  No running instances found." }
if ($left) {
    Write-Host ("  Remaining PIDs: " + ($left -join ", "))
} else {
    Write-Host "  All studio ports are clear."
}
