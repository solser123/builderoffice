$ErrorActionPreference = "Stop"
$OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$account = Read-Host "네이버 메일 주소"
$folder = Read-Host "메일 폴더명 (기본 받은메일함은 INBOX)"
$company = Read-Host "빌더오피스 메일 증빙함에 표시된 회사 ID"
$email = Read-Host "빌더오피스 대표 또는 관리자 로그인 이메일"
if (!$account -or !$folder -or !$company -or !$email) { throw "필수 설정을 입력하세요." }
Write-Host "선택한 폴더의 최근 7일 자료부터 회사 메일 증빙함으로 전송합니다. 종료는 Ctrl+C입니다."
$naver = Read-Host "네이버 전용 앱 비밀번호" -AsSecureString
$office = Read-Host "빌더오피스 관리자 비밀번호" -AsSecureString
try {
    @{
        mail = $account.Trim()
        folder = $folder.Trim()
        company = $company.Trim()
        email = $email.Trim()
        appPassword = [System.Net.NetworkCredential]::new("", $naver).Password
        password = [System.Net.NetworkCredential]::new("", $office).Password
    } | ConvertTo-Json -Compress | & node (Join-Path $PSScriptRoot "collect.cjs")
} finally {
    $naver.Dispose()
    $office.Dispose()
}
