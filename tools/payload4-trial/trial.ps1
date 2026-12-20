param([Parameter(Mandatory)][string]$Core,[Parameter(Mandatory)][string]$PgBin)
$ErrorActionPreference='Stop'
$pg=(Resolve-Path -LiteralPath $PgBin).Path
$lab=$PSScriptRoot
$dir=Join-Path $lab 'cluster'
if($dir.Contains(' ') -or (Test-Path -LiteralPath "$lab/setup.tmp") -or (Test-Path -LiteralPath $dir)){throw 'Use a fresh isolated lab directory'}
$env:GUARDIAN_FIXTURE_PASSWORD=[Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(24)).ToLowerInvariant()
$env:PGPASSWORD=$env:GUARDIAN_FIXTURE_PASSWORD
$env:PAYLOAD_TELEMETRY_DISABLED='1'
$env:NODE_ENV='development'
$pw=Join-Path $lab 'setup.tmp'
try{
 [IO.File]::WriteAllText($pw,$env:PGPASSWORD)
 & "$pg\initdb.exe" -D $dir -U fixture -A scram-sha-256 --pwfile=$pw --no-locale -E UTF8
 if($LASTEXITCODE){throw 'initdb failed'}
}finally{[IO.File]::Delete($pw)}
$server=Start-Process -FilePath "$pg\pg_ctl.exe" -ArgumentList @('-D',$dir,'-l',"$lab/cluster.log",'-o','"-h 127.0.0.1 -p 55942"','-w','start') -WindowStyle Hidden -PassThru
$server.WaitForExit()
if($server.ExitCode){throw 'Cluster could not start'}
try{
 & "$pg\createdb.exe" -h 127.0.0.1 -p 55942 -U fixture guardian_trial
 if($LASTEXITCODE){throw 'Fixture database unavailable'}
 foreach($phase in 'seed','check'){
  $PSNativeCommandUseErrorActionPreference=$false
  node "$lab/trial.mjs" $phase $Core 2>&1 | ForEach-Object { "$_" -replace $env:PGPASSWORD, "[redacted]" }
  if($LASTEXITCODE){throw "Failed $phase"}
 }
}finally{& "$pg\pg_ctl.exe" -D $dir -m fast -w stop}
