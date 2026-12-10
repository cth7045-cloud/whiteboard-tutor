# 윈도우에 로그인하면 튜터 서버를 창 없이 켜 둔다 (시작프로그램 폴더에 바로가기를 만든다).
#   켜기 / 재시작:  powershell -ExecutionPolicy Bypass -File autostart.ps1
#   끄기:           powershell -ExecutionPolicy Bypass -File autostart.ps1 -Remove
param([switch]$Remove)
$lnk = Join-Path ([Environment]::GetFolderPath('Startup')) 'whiteboard-tutor.lnk'
$argv = "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$PSScriptRoot\run-forever.ps1`""

# 이미 돌고 있는 자동 실행 서버는 먼저 멈춘다 (그래서 다시 실행하면 재시작이 된다)
Get-CimInstance Win32_Process |
  Where-Object { $_.CommandLine -like '*run-forever.ps1*' -or $_.CommandLine -like '*server.mjs --no-open*' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

if ($Remove) {
  Remove-Item $lnk -ErrorAction SilentlyContinue
  '자동 실행을 끄고 서버를 멈췄어요.'
  return
}
if (-not [Environment]::GetEnvironmentVariable('GEMINI_API_KEY', 'User')) {
  'GEMINI_API_KEY가 사용자 환경변수에 없어요. 먼저 이렇게 저장한 뒤 다시 실행하세요:'
  "  [Environment]::SetEnvironmentVariable('GEMINI_API_KEY', '내 키', 'User')"
  exit 1
}
$s = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk)
$s.TargetPath = 'powershell.exe'
$s.Arguments = $argv
$s.WorkingDirectory = $PSScriptRoot
$s.WindowStyle = 7
$s.Save()
Start-Process powershell.exe -ArgumentList $argv -WindowStyle Hidden    # 지금 바로도 켠다
'자동 실행을 켰어요. 이제 http://localhost:8787 만 열면 돼요. (기록: server.log)'
