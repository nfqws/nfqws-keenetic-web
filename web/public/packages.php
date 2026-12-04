<?php

function packageName(string $target): string
{
  if ($target === 'web') {
    return 'nfqws-keenetic-web';
  }
  if ($target === 'nfqws') {
    return NFQWS2 ? 'nfqws2-keenetic' : 'nfqws-keenetic';
  }
  throw new RuntimeException('Invalid package');
}

function packageAssetSuffix(string $package): string
{
  if (!ROOT_DIR) {
    return file_exists('/usr/bin/apk') ? 'all_openwrt.apk' : 'all_openwrt.ipk';
  }
  if ($package === 'nfqws-keenetic-web') {
    return 'all_entware.ipk';
  }
  exec('opkg status ' . escapeshellarg($package), $lines);
  foreach ($lines as $line) {
    if (preg_match('/^Architecture: (all|mips-3\.4|mipsel-3\.4|aarch64-3\.10)$/D', $line, $match)) {
      return $match[1] === 'all' ? 'all_entware.ipk' : $match[1] . '.ipk';
    }
  }
  throw new RuntimeException('Cannot determine installed package architecture');
}

function packageDownload(string $url, $file = null)
{
  $curl = curl_init($url);
  curl_setopt_array($curl, [
    CURLOPT_USERAGENT => 'nfqws-keenetic-web',
    CURLOPT_FOLLOWLOCATION => true,
    CURLOPT_MAXREDIRS => 5,
    CURLOPT_PROTOCOLS => CURLPROTO_HTTPS,
    CURLOPT_REDIR_PROTOCOLS => CURLPROTO_HTTPS,
    CURLOPT_CONNECTTIMEOUT => 15,
    CURLOPT_TIMEOUT => $file ? 180 : 30,
    CURLOPT_FAILONERROR => true,
    CURLOPT_MAXFILESIZE => 32 * 1024 * 1024,
  ]);
  if ($file) {
    curl_setopt($curl, CURLOPT_FILE, $file);
  } else {
    curl_setopt($curl, CURLOPT_RETURNTRANSFER, true);
  }
  $result = curl_exec($curl);
  $error = curl_error($curl);
  $status = curl_getinfo($curl, CURLINFO_HTTP_CODE);
  curl_close($curl);
  if ($result === false || $status !== 200) {
    throw new RuntimeException('GitHub download failed (HTTP ' . $status . '): ' . $error);
  }
  return $result;
}

function packageReleaseAsset(array $release, string $package, string $version, string $suffix): array
{
  $tag = 'v' . $version;
  if (($release['tag_name'] ?? '') !== $tag || ($release['draft'] ?? false)) {
    throw new RuntimeException('Invalid package release');
  }
  $name = $package . '_' . $version . '_' . $suffix;
  $url = 'https://github.com/nfqws/' . $package . '/releases/download/' . $tag . '/' . $name;
  foreach ($release['assets'] ?? [] as $asset) {
    if (($asset['name'] ?? '') === $name && ($asset['browser_download_url'] ?? '') === $url) {
      return ['url' => $url, 'digest' => $asset['digest'] ?? null];
    }
  }
  throw new RuntimeException('This version is not available for this device');
}

function installPackageAction(string $target, string $version): array
{
  $temp = false;
  $file = false;
  try {
    $package = packageName($target);
    if (!preg_match('/^\d+\.\d+\.\d+$/D', $version)) {
      throw new RuntimeException('Invalid package version');
    }
    // Resolve the selected release on the server, never a URL supplied by the browser.
    $suffix = packageAssetSuffix($package);
    $release = json_decode(packageDownload('https://api.github.com/repos/nfqws/' . $package . '/releases/tags/v' . $version), true, 512, JSON_THROW_ON_ERROR);
    $selected = packageReleaseAsset($release, $package, $version, $suffix);
    $temp = tempnam(sys_get_temp_dir(), 'nfqws-package-');
    if ($temp === false || ($file = fopen($temp, 'wb')) === false) {
      throw new RuntimeException('Cannot create temporary package file');
    }
    packageDownload($selected['url'], $file);
    fclose($file);
    $file = false;
    if (!filesize($temp)) {
      throw new RuntimeException('Downloaded package is empty');
    }
    if ($selected['digest'] !== null && $selected['digest'] !== 'sha256:' . hash_file('sha256', $temp)) {
      throw new RuntimeException('Package checksum mismatch');
    }
    $extension = '.' . pathinfo($suffix, PATHINFO_EXTENSION);
    if (!rename($temp, $temp . $extension)) {
      throw new RuntimeException('Cannot prepare downloaded package');
    }
    $temp .= $extension;
    $command = $extension === '.apk' ? 'apk add ' : 'opkg --force-downgrade install ';
    exec($command . escapeshellarg($temp) . ' 2>&1', $output, $status);
    return ['status' => $status, 'output' => $output];
  } catch (Throwable $error) {
    return ['status' => 1, 'output' => [$error->getMessage()]];
  } finally {
    if (is_resource($file)) {
      fclose($file);
    }
    if ($temp !== false && is_file($temp)) {
      unlink($temp);
    }
  }
}
