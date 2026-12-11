# Creates the Android upload keystore and android\key.properties. Run it yourself in a terminal:
#   .\scripts\make-upload-keystore.ps1
# You type the password; it is never shown or sent anywhere. BACK UP the .jks file and the password
# (password manager + an offline copy). Losing them means a support request to Google to reset the key.
$ErrorActionPreference = 'Stop'
$android = Join-Path $PSScriptRoot '..\mobile\android'
$jks = Join-Path $android 'upload-keystore.jks'
$props = Join-Path $android 'key.properties'
if (Test-Path $jks) { throw "Keystore already exists: $jks (not overwriting)" }

$kt = Get-Command keytool -ErrorAction SilentlyContinue
$keytool = if ($kt) { $kt.Source } else { $null }
if (-not $keytool) {
    $studio = "$env:ProgramFiles\Android\Android Studio\jbr\bin\keytool.exe"
    if (Test-Path $studio) { $keytool = $studio } else { throw 'keytool not found. Install a JDK or Android Studio.' }
}

$secure = Read-Host 'Choose a keystore password (min 8 chars)' -AsSecureString
$confirm = Read-Host 'Repeat it' -AsSecureString
$p1 = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure))
$p2 = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($confirm))
if ($p1 -ne $p2 -or $p1.Length -lt 8) { throw 'Passwords differ or are too short.' }

& $keytool -genkeypair -v -keystore $jks -storetype JKS -keyalg RSA -keysize 2048 -validity 10000 `
    -alias upload -storepass $p1 -keypass $p1 `
    -dname 'CN=Investprop, O=Investprop (Pty) Ltd, L=Johannesburg, ST=Gauteng, C=ZA'
if ($LASTEXITCODE -ne 0) { throw 'keytool failed' }

@"
storePassword=$p1
keyPassword=$p1
keyAlias=upload
storeFile=upload-keystore.jks
"@ | Set-Content -Path $props -Encoding ASCII
Write-Host "Created $jks and $props. Both are git-ignored. Back them up now."
