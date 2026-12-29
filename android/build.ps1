$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$ProjectRoot = Split-Path -Parent $Root
$PublicDir = Join-Path $ProjectRoot "public"
$BuildDir = Join-Path $Root "build"
$OutDir = Join-Path $ProjectRoot "dist"
$AssetsDir = Join-Path $BuildDir "assets"

$Sdk = "C:\Android\sdk"
$Bt = Join-Path $Sdk "build-tools\35.0.0"
$AndroidJar = Join-Path $Sdk "platforms\android-35\android.jar"
$Jdk = "C:\Java\jdk-17\bin"

if (Test-Path $BuildDir) { Remove-Item -Recurse -Force $BuildDir }
New-Item -ItemType Directory -Force -Path $BuildDir, (Join-Path $BuildDir "gen"), (Join-Path $BuildDir "classes"), (Join-Path $BuildDir "dex"), $AssetsDir, $OutDir | Out-Null

# Copy web app assets
Copy-Item -Path (Join-Path $PublicDir "*") -Destination $AssetsDir -Recurse -Force

# 1. Compile resources with aapt2
$CompiledRes = Join-Path $BuildDir "res.zip"
& "$Bt\aapt2.exe" compile --dir (Join-Path $Root "res") -o $CompiledRes
if ($LASTEXITCODE -ne 0) { throw "aapt2 compile failed" }

# 2. Link resources and assets into unsigned APK
$UnsignedApk = Join-Path $BuildDir "unsigned.apk"
& "$Bt\aapt2.exe" link `
    -o $UnsignedApk `
    -I $AndroidJar `
    --manifest (Join-Path $Root "AndroidManifest.xml") `
    --java (Join-Path $BuildDir "gen") `
    -A $AssetsDir `
    $CompiledRes
if ($LASTEXITCODE -ne 0) { throw "aapt2 link failed" }

# 3. Compile Java sources
$JavaFiles = Get-ChildItem -Path (Join-Path $Root "src"), (Join-Path $BuildDir "gen") -Recurse -Filter "*.java" | Select-Object -ExpandProperty FullName
& "$Jdk\javac.exe" -encoding UTF-8 --release 11 -cp $AndroidJar -d (Join-Path $BuildDir "classes") $JavaFiles
if ($LASTEXITCODE -ne 0) { throw "javac failed" }

# 4. Dex classes with d8
$ClassFiles = Get-ChildItem -Path (Join-Path $BuildDir "classes") -Recurse -Filter "*.class" | Select-Object -ExpandProperty FullName
& "$Bt\d8.bat" --lib $AndroidJar --min-api 24 --output (Join-Path $BuildDir "dex") $ClassFiles
if ($LASTEXITCODE -ne 0) { throw "d8 failed" }

# 5. Add classes.dex to APK (using jar.exe)
Push-Location (Join-Path $BuildDir "dex")
& "$Jdk\jar.exe" -uf $UnsignedApk "classes.dex"
Pop-Location
if ($LASTEXITCODE -ne 0) { throw "jar add classes.dex failed" }

# 6. Align APK
$AlignedApk = Join-Path $BuildDir "aligned.apk"
& "$Bt\zipalign.exe" -f -p 4 $UnsignedApk $AlignedApk
if ($LASTEXITCODE -ne 0) { throw "zipalign failed" }

# 7. Generate local debug keystore if missing and sign APK
$Keystore = Join-Path $Root "debug.keystore"
if (-not (Test-Path $Keystore)) {
    & "$Jdk\keytool.exe" -genkeypair `
        -v `
        -keystore $Keystore `
        -storepass android `
        -alias androiddebugkey `
        -keypass android `
        -keyalg RSA `
        -keysize 2048 `
        -validity 10000 `
        -dname "CN=ShopSwipe,O=Local,C=RU" | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "keytool failed" }
}

$FinalApk = Join-Path $OutDir "shop-swipe.apk"
& "$Bt\apksigner.bat" sign `
    --ks $Keystore `
    --ks-pass pass:android `
    --key-pass pass:android `
    --out $FinalApk `
    $AlignedApk
if ($LASTEXITCODE -ne 0) { throw "apksigner failed" }

& "$Bt\apksigner.bat" verify --verbose $FinalApk | Select-Object -First 6
Get-Item $FinalApk | Select-Object FullName, Length
