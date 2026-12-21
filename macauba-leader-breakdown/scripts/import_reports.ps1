<#
.SYNOPSIS
  Importador em lote de prints de Tournament Reports do Instagram @macaubatcg.
.DESCRIPTION
  1) Coloque os prints (PNG/JPG/WEBP) dentro de reports_inbox\ (ex: 40_top8.png, 40_meta.png ou subpastas 40\, 41\...).
  2) Defina sua chave Gemini: $env:GEMINI_API_KEY = "AIza..."
  3) Execute: .\scripts\import_reports.ps1
#>
param(
  [string]$Folder = (Join-Path (Split-Path -Parent $PSScriptRoot) "reports_inbox")
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$DataPath = Join-Path $Root "data\tournaments.json"
$LeadersPath = Join-Path $Root "data\leaders.json"
$CsvPath = Join-Path $Root "data\macauba_breakdown.csv"

$Data = Get-Content -Raw -Encoding UTF8 $DataPath | ConvertFrom-Json
$Leaders = (Get-Content -Raw -Encoding UTF8 $LeadersPath | ConvertFrom-Json).leaders

function Export-BreakdownCsv {
  param($TourneyData, $LeaderCatalog, $OutCsv)
  $rows = @()
  foreach ($ed in $TourneyData.editions) {
    $stByLeader = @{}
    foreach ($s in $ed.standings) {
      if (-not $stByLeader.ContainsKey($s.leader)) { $stByLeader[$s.leader] = @() }
      $stByLeader[$s.leader] += $s
    }
    $allCodes = [System.Collections.Generic.HashSet[string]]::new()
    if ($ed.meta_breakdown) {
      foreach ($p in $ed.meta_breakdown.PSObject.Properties) { [void]$allCodes.Add($p.Name) }
    }
    foreach ($k in $stByLeader.Keys) { [void]$allCodes.Add($k) }

    foreach ($code in ($allCodes | Sort-Object)) {
      $lInfo = $LeaderCatalog.$code
      $lName = if ($lInfo) { $lInfo.name } else { $code }
      $lCol = if ($lInfo) { $lInfo.colors -join '/' } else { '' }
      $playersCount = if ($ed.meta_breakdown -and $ed.meta_breakdown.PSObject.Properties[$code]) { [int]$ed.meta_breakdown.$code } else { $stByLeader[$code].Count }
      $list = if ($stByLeader.ContainsKey($code)) { $stByLeader[$code] } else { @() }
      $wins = ($list | Measure-Object -Property wins -Sum).Sum
      $losses = ($list | Measure-Object -Property losses -Sum).Sum
      $tops = ($list | Where-Object { $_.is_top -ne $false }).Count
      $titles = ($list | Where-Object { $_.place -eq 1 }).Count
      $podiums = ($list | Where-Object { $_.place -le 3 }).Count
      $rows += [PSCustomObject]@{
        edicao           = $ed.label
        data             = $ed.date
        formato          = $ed.format
        tipo             = $ed.type
        inscritos_edicao = $ed.players
        instagram_url    = $ed.instagram_url
        codigo_lider     = $code
        nome_lider       = $lName
        cor              = $lCol
        players_lider    = $playersCount
        vitorias         = if ($null -eq $wins) { 0 } else { [int]$wins }
        derrotas         = if ($null -eq $losses) { 0 } else { [int]$losses }
        vezes_no_top     = $tops
        podios_top3      = $podiums
        titulos_1lugar   = $titles
      }
    }
  }
  $rows | Export-Csv -Path $OutCsv -NoTypeInformation -Encoding UTF8
  Write-Host "CSV atualizado: $OutCsv ($($rows.Count) linhas)" -ForegroundColor Green
}

$Images = Get-ChildItem -Path $Folder -Recurse -File -Include *.png, *.jpg, *.jpeg, *.webp -ErrorAction SilentlyContinue
if ($Images -and $Images.Count -gt 0) {
  if ([string]::IsNullOrWhiteSpace($env:GEMINI_API_KEY)) {
    Write-Warning "Encontradas $($Images.Count) imagem(ns) em $Folder, mas GEMINI_API_KEY não está definida."
    Write-Host 'Defina com: $env:GEMINI_API_KEY = "SUA_CHAVE" ou use o OCR gratuito diretamente no navegador na aba Importar Reports.' -ForegroundColor Yellow
  } else {
    $Groups = $Images | Group-Object {
      if ($_.DirectoryName -ne $Folder) { $_.Directory.Name }
      elseif ($_.BaseName -match '^(\d{2,3})') { $Matches[1] }
      else { $_.BaseName }
    }

    $CatalogLines = ($Leaders.PSObject.Properties | ForEach-Object {
      "$($_.Name): $($_.Value.name) ($($_.Value.colors -join '/'))"
    }) -join "`n"

    foreach ($g in $Groups) {
      Write-Host "Lendo grupo '$($g.Name)' ($($g.Count) imagem(ns)) via Gemini Vision..." -ForegroundColor Cyan
      $parts = @(
        @{
          text = @"
Extraia os dados do Tournament Report do Macaúba TCG (One Piece Card Game) das imagens a seguir.
Retorne APENAS JSON válido no formato:
{
  "label": "40ª edição",
  "date": "YYYY-MM-DD",
  "format": "OP18",
  "players": 18,
  "standings": [
    { "place": 1, "player": "Nome", "leader": "OP09-042", "wins": 5, "losses": 0, "ties": 0, "is_top": true }
  ],
  "meta_breakdown": { "OP09-042": 3 }
}
Catálogo de códigos oficiais:
$CatalogLines
"@
        }
      )

      foreach ($img in $g.Group) {
        $ext = $img.Extension.ToLowerInvariant()
        $mime = if ($ext -eq ".png") { "image/png" } elseif ($ext -eq ".webp") { "image/webp" } else { "image/jpeg" }
        $b64 = [Convert]::ToBase64String([System.IO.File]::ReadAllBytes($img.FullName))
        $parts += @{ inlineData = @{ mimeType = $mime; data = $b64 } }
      }

      $body = @{
        contents         = @(@{ parts = $parts })
        generationConfig = @{ responseMimeType = "application/json"; temperature = 0.1 }
      } | ConvertTo-Json -Depth 8

      $url = "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=$($env:GEMINI_API_KEY)"
      $resp = Invoke-RestMethod -Uri $url -Method Post -ContentType "application/json" -Body $body
      $raw = $resp.candidates[0].content.parts[0].text
      $parsed = $raw | ConvertFrom-Json

      $label = [string]$parsed.label
      $idSlug = ($label.ToLowerInvariant() -replace '[^a-z0-9]+', '-').Trim('-')
      $newEd = [PSCustomObject]@{
        id              = "ed-$idSlug"
        edition_number  = $null
        label           = $label
        title           = "$label — Macaúba TCG"
        type            = "regular"
        date            = [string]$parsed.date
        format          = [string]$parsed.format
        players         = [int]$parsed.players
        rounds          = if ($parsed.standings.Count -gt 0) { [int]$parsed.standings[0].wins + [int]$parsed.standings[0].losses } else { 5 }
        top_cut_size    = ($parsed.standings | Where-Object { $_.is_top -ne $false }).Count
        has_leader_data = $true
        instagram_url   = $null
        standings       = $parsed.standings
        meta_breakdown  = $parsed.meta_breakdown
      }

      $Data.editions = @($newEd) + @($Data.editions | Where-Object { $_.label -ne $label })
      Write-Host "  -> $label importada com sucesso!" -ForegroundColor Green
    }
  }
}

$Data.meta.last_updated = (Get-Date -Format "yyyy-MM-dd")
$Data | ConvertTo-Json -Depth 10 | Set-Content -Path $DataPath -Encoding UTF8
Export-BreakdownCsv -TourneyData $Data -LeaderCatalog $Leaders -OutCsv $CsvPath
Write-Host "Base salva em $DataPath" -ForegroundColor Green
