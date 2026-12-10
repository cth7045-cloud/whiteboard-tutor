# 튜터 서버를 계속 켜 둔다: 꺼지면 5초 뒤 다시 켠다. autostart.ps1이 로그인 때 창 없이 실행한다.
Set-Location $PSScriptRoot
$key = [Environment]::GetEnvironmentVariable('GEMINI_API_KEY', 'User')
if ($key) { $env:GEMINI_API_KEY = $key }
while (Test-Path server.mjs) {          # 폴더가 지워지면 멈춘다
  cmd /c "node server.mjs --no-open >> server.log 2>&1"
  Start-Sleep 5
}
