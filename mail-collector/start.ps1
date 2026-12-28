param([string]$BackupFolder)
$ErrorActionPreference = "Stop"
$OutputEncoding = [System.Text.UTF8Encoding]::new($false)
if ($BackupFolder) {
    $BackupFolder = (Resolve-Path -LiteralPath $BackupFolder).ProviderPath
    if (!(Test-Path -LiteralPath $BackupFolder -PathType Container)) { throw "폴더 경로를 확인하세요." }
    Write-Host "이 폴더의 모든 EML 및 ZIP 속 메일에서 대상 증빙을 회사에 전송합니다. 전용 폴더만 지정하세요. 종료는 Ctrl+C입니다."
} else {
$account = Read-Host "네이버 메일 주소"
$folder = Read-Host "메일 폴더명 (Enter = 받은메일함 INBOX)"
if ([string]::IsNullOrWhiteSpace($folder)) { $folder = "INBOX" }
}
$company = Read-Host "빌더오피스 메일 증빙함에 표시된 회사 ID"
$email = Read-Host "빌더오피스 대표 또는 관리자 로그인 이메일"
if ((!$BackupFolder -and (!$account -or !$folder)) -or !$company -or !$email) { throw "필수 설정을 입력하세요." }
if (!$BackupFolder) {
Write-Host "선택한 폴더($folder)의 최근 7일 자료부터 회사 메일 증빙함으로 전송합니다. 종료는 Ctrl+C입니다."
$naver = Read-Host "네이버 앱 비밀번호 (평소 로그인 비밀번호 입력 금지)" -AsSecureString
}
$office = Read-Host "빌더오피스 관리자 비밀번호" -AsSecureString
try {
    @{
        backup = $BackupFolder
        mail = "$account".Trim()
        folder = "$folder".Trim()
        company = $company.Trim()
        email = $email.Trim()
        appPassword = $(if (!$BackupFolder) { [System.Net.NetworkCredential]::new("", $naver).Password })
        password = [System.Net.NetworkCredential]::new("", $office).Password
    } | ConvertTo-Json -Compress | & node (Join-Path $PSScriptRoot "collect.cjs")
} finally {
    if (!$BackupFolder) { $naver.Dispose() }
    $office.Dispose()
}
