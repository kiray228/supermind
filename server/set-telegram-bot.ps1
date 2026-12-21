# Подключить Telegram-бота поддержки SuperMind — для PowerShell. Ввод токена скрыт.
#   powershell -ExecutionPolicy Bypass -File server\set-telegram-bot.ps1 [-Yes]
#   -Yes — без вопросов: чат владельца — первый личный чат, написавший боту; сервер выкладывается сразу.
#
# Что делает:
#   1) проверяет токен у Telegram (бот создаётся заранее у @BotFather);
#   2) ждёт, пока вы нажмёте «Запустить» в чате с ботом, и запоминает ваш чат — только из него бот принимает ответы;
#   3) сохраняет токен и чат в server\.env.telegram (git этот файл не видит) — оттуда берёт scripts/tg-send.mjs;
#   4) с вашего согласия выкладывает сервер с переменными TELEGRAM_BOT_TOKEN и TELEGRAM_CHAT_ID (остальные не меняются);
#   5) ставит вебхук https://api.supermind.kz/telegram, описание и команды бота, присылает проверочное сообщение.
param([switch]$Yes)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$webhook = 'https://api.supermind.kz/telegram'

$secure = Read-Host -Prompt 'Токен бота от @BotFather (123456:ABC..., ввод скрыт)' -AsSecureString
$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
try { $token = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
$token = $token.Trim()
if ($token -notmatch '^\d{5,}:[A-Za-z0-9_-]{30,}$') { Write-Host 'Это не похоже на токен бота - отмена' -ForegroundColor Yellow; exit 1 }

function Invoke-Tg([string]$method, $body = @{}) {
  $json = $body | ConvertTo-Json -Depth 6 -Compress
  $bytes = [Text.Encoding]::UTF8.GetBytes($json)
  $r = Invoke-RestMethod -Method Post -Uri "https://api.telegram.org/bot$token/$method" -ContentType 'application/json; charset=utf-8' -Body $bytes -TimeoutSec 40
  if (-not $r.ok) { throw "Telegram ${method}: $($r.description)" }
  return $r.result
}

try { $me = Invoke-Tg 'getMe' } catch { Write-Host 'Telegram не принял токен - скопируйте его из @BotFather целиком.' -ForegroundColor Yellow; exit 1 }
Write-Host "Бот найден: @$($me.username) ($($me.first_name))" -ForegroundColor Green

# Чат владельца: getUpdates работает, только пока вебхук снят
$null = Invoke-Tg 'deleteWebhook' @{ drop_pending_updates = $false }
Write-Host ''
Write-Host "Откройте в Telegram https://t.me/$($me.username) и нажмите «Запустить» (или отправьте боту любое сообщение)." -ForegroundColor Cyan
Write-Host 'Жду до 3 минут...'
$chat = $null
$offset = 0
$deadline = (Get-Date).AddMinutes(3)
while (-not $chat -and (Get-Date) -lt $deadline) {
  $updates = Invoke-Tg 'getUpdates' @{ offset = $offset; timeout = 25; allowed_updates = @('message') }
  foreach ($u in $updates) {
    $offset = $u.update_id + 1
    if ($u.message -and $u.message.chat.type -eq 'private') { $chat = $u.message.chat }
  }
}
if (-not $chat) { Write-Host 'Сообщение от вас не пришло - запустите скрипт ещё раз.' -ForegroundColor Yellow; exit 1 }
$who = (@($chat.first_name, $chat.last_name) | Where-Object { $_ }) -join ' '
if ($chat.username) { $who += " (@$($chat.username))" }
$answer = if ($Yes) { Write-Host "Чат владельца: $who"; 'y' } else { Read-Host "Это вы: $who ? Только этот чат будет получать обращения и отвечать пользователям. [y/n]" }
if ($answer -notmatch '^(y|д|yes|да)$') { Write-Host 'Отмена'; exit 1 }
$null = Invoke-Tg 'getUpdates' @{ offset = $offset; timeout = 0 }  # прочитанное не придёт в вебхук повторно

# Локальный файл для scripts/tg-send.mjs (server/.gitignore: .env*)
$envFile = Join-Path $PSScriptRoot '.env.telegram'
$lines = @(
  '# Telegram-бот поддержки SuperMind. НЕ коммитить и никому не пересылать (server/.gitignore: .env*).',
  "# Бот: @$($me.username). Создан server/set-telegram-bot.ps1 $(Get-Date -Format 'yyyy-MM-dd').",
  "TELEGRAM_BOT_TOKEN=$token",
  "TELEGRAM_CHAT_ID=$($chat.id)"
)
[IO.File]::WriteAllText($envFile, ($lines -join "`n") + "`n", (New-Object Text.UTF8Encoding($false)))
Write-Host "Сохранено в $envFile" -ForegroundColor Green

# Выкладка сервера с переменными бота
Write-Host ''
$answer = if ($Yes) { 'y' } else { Read-Host 'Выложить сервер SuperMind (api.supermind.kz) с ботом сейчас? Код - из этой папки, остальные переменные не меняются. [y/n]' }
if ($answer -notmatch '^(y|д|yes|да)$') {
  Write-Host 'Сервер не выложен. Токен сохранён локально - запустите скрипт ещё раз, когда будете готовы.'
  exit 0
}
$neon = (Get-Command neon -ErrorAction SilentlyContinue).Source
$cands = @()
if ($env:APPDATA) { $cands += (Join-Path $env:APPDATA 'npm/neon.cmd') }
$cands += 'C:/Users/Ернар/AppData/Roaming/npm/neon.cmd'
$cands += @(Get-ChildItem 'C:/Users/*/AppData/Roaming/npm/neon.cmd' -ErrorAction SilentlyContinue | ForEach-Object { $_.FullName })
if (-not $neon) { $neon = $cands | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -First 1 }
$prefix = @()
if (-not $neon) {
  $npx = (Get-Command npx.cmd -ErrorAction SilentlyContinue).Source
  if (-not $npx) { $npx = (Get-Command npx -ErrorAction SilentlyContinue).Source }
  if (-not $npx -and (Test-Path -LiteralPath 'C:/Program Files/nodejs/npx.cmd')) { $npx = 'C:/Program Files/nodejs/npx.cmd' }
  if (-not $npx) { Write-Host "Не найден Neon CLI. APPDATA=$env:APPDATA"; exit 1 }
  $neon = $npx
  $prefix = @('--yes', 'neonctl@7.0.6')
}
Write-Host "Neon CLI: $neon"
# --env обновляет только эти переменные: почта, ИИ, вход через Google/Apple остаются
& $neon @prefix functions deploy supermind --src src/index.ts `
  --project-id summer-math-35594657 --branch br-soft-term-b1xn6yim `
  --env "TELEGRAM_BOT_TOKEN=$token" --env "TELEGRAM_CHAT_ID=$($chat.id)"
if ($LASTEXITCODE -ne 0) { Write-Host "Выкладка не удалась (код $LASTEXITCODE)"; exit $LASTEXITCODE }

# Вебхук: секрет выводится из токена так же, как на сервере (src/telegram.ts → webhookSecret)
$hmac = [System.Security.Cryptography.HMACSHA256]::new([Text.Encoding]::UTF8.GetBytes($token))
$secret = -join ($hmac.ComputeHash([Text.Encoding]::UTF8.GetBytes('supermind-telegram-webhook')) | ForEach-Object { $_.ToString('x2') })
$null = Invoke-Tg 'setWebhook' @{ url = $webhook; secret_token = $secret; allowed_updates = @('message', 'callback_query'); drop_pending_updates = $true }

# Оформление: описание для посторонних, команды — только в чате владельца
$null = Invoke-Tg 'setMyDescription' @{ description = "Служебный бот SuperMind: обращения в поддержку и материалы для команды.`n`nНаписать нам: приложение SuperMind → «Ещё» → «Поддержка»." }
$null = Invoke-Tg 'setMyShortDescription' @{ short_description = 'Служебный бот SuperMind. Поддержка — в приложении: «Ещё» → «Поддержка».' }
$null = Invoke-Tg 'setMyCommands' @{ commands = @(@{ command = 'open'; description = 'Открытые обращения' }, @{ command = 'help'; description = 'Как отвечать пользователям' }); scope = @{ type = 'chat'; chat_id = $chat.id } }

$null = Invoke-Tg 'sendMessage' @{ chat_id = $chat.id; text = "✅ Бот подключён к SuperMind.`n`nСюда будут приходить обращения из приложения - ответ реплаем уйдёт пользователю. Команды: /open, /help." }
Remove-Variable token
Write-Host ''
Write-Host 'Готово: бот подключён. Напишите в чат Claude «готово» — я проверю.' -ForegroundColor Green
