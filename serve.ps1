param(
  [string]$Root = "./client",
  [int]$Port = 8080
)

$Root = (Resolve-Path $Root).Path
$listener = New-Object System.Net.HttpListener
$prefix = "http://localhost:$Port/"
$listener.Prefixes.Add($prefix)
$listener.Start()
Write-Host "Preview URL: $prefix"

function Get-ContentType($path) {
  switch ([System.IO.Path]::GetExtension($path).ToLower()) {
    ".html" { "text/html" }
    ".css"  { "text/css" }
    ".js"   { "application/javascript" }
    ".json" { "application/json" }
    ".png"  { "image/png" }
    ".jpg"  { "image/jpeg" }
    ".jpeg" { "image/jpeg" }
    ".svg"  { "image/svg+xml" }
    ".ico"  { "image/x-icon" }
    ".webm" { "video/webm" }
    ".mp4"  { "video/mp4" }
    default { "application/octet-stream" }
  }
}

while ($true) {
  $ctx = $listener.GetContext()
  $req = $ctx.Request
  $res = $ctx.Response
  $rel = $req.Url.AbsolutePath.TrimStart("/")
  if ([string]::IsNullOrEmpty($rel)) { $rel = "index.html" }
  $file = Join-Path $Root $rel
  if (-not (Test-Path $file)) { $file = Join-Path $Root "index.html" }
  try {
    $bytes = [System.IO.File]::ReadAllBytes($file)
    $res.ContentType = Get-ContentType $file
    $res.StatusCode = 200
    $res.OutputStream.Write($bytes,0,$bytes.Length)
  } catch {
    $res.StatusCode = 500
    $msg = [System.Text.Encoding]::UTF8.GetBytes("Server Error")
    $res.OutputStream.Write($msg,0,$msg.Length)
  } finally {
    $res.OutputStream.Close()
  }
}
