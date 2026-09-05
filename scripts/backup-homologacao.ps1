param(
  [Parameter(Mandatory=$true)][string]$DatabaseUrlSemSenha,
  [string]$Diretorio = "backups"
)

$ErrorActionPreference = 'Stop'
$uri = [Uri]$DatabaseUrlSemSenha
if ($uri.UserInfo -match ':') { throw 'A URL não pode conter senha. Use postgresql://usuario@host:porta/banco.' }
if ($uri.Host -in @('localhost','127.0.0.1','::1') -or $uri.AbsolutePath -match '(?i)(dev|test|local)') { throw 'Para backup de homologação, o destino local/desenvolvimento/teste é recusado.' }
New-Item -ItemType Directory -Force -Path $Diretorio | Out-Null
$arquivo = Join-Path $Diretorio ("bloquinho-homologacao-{0}.dump" -f (Get-Date -Format 'yyyyMMdd-HHmmss'))
Write-Host "O pg_dump solicitará a senha sem exibi-la. Destino: $($uri.Host):$($uri.Port)/$($uri.AbsolutePath.TrimStart('/'))"
& pg_dump --format=custom --file $arquivo --dbname $DatabaseUrlSemSenha --no-owner --no-privileges
if ($LASTEXITCODE -ne 0) { Remove-Item -LiteralPath $arquivo -ErrorAction SilentlyContinue; throw 'pg_dump falhou.' }
& pg_restore --list $arquivo | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'O dump não pôde ser lido por pg_restore.' }
Write-Host "Dump verificável criado: $arquivo"
