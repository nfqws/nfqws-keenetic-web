<?php

ini_set('memory_limit', '32M');

define('NFQWS2', file_exists('/opt/usr/bin/nfqws2') || file_exists('/usr/bin/nfqws2'));
define('ROOT_DIR', (file_exists('/opt/usr/bin/nfqws2') || file_exists('/opt/usr/bin/nfqws')) ? '/opt' : '');
const CONF_FILE = ROOT_DIR . '/etc/nfqws_web.conf';
const SCRIPT_NAME = ROOT_DIR ? (NFQWS2 ? 'S51nfqws2' : 'S51nfqws') : (NFQWS2 ? 'nfqws2-keenetic' : 'nfqws-keenetic');
const CONF_DIR = NFQWS2 ? '/etc/nfqws2' : '/etc/nfqws';
const LISTS_DIR = NFQWS2 ? '/etc/nfqws2/lists' : '/etc/nfqws';
const LOGS_DIR = '/var/log';
const LOG_TAIL_BYTES = 1024 * 1024;
const LUA_DIR = '/etc/nfqws2/lua';

require_once __DIR__ . '/strategies.php';
require_once __DIR__ . '/packages.php';

function normalizeString(string $s): string
{
  // Convert all line-endings to UNIX format.
  $s = str_replace(array("\r\n", "\r", "\n"), "\n", $s);

  // Don't allow out-of-control blank lines.
  $s = preg_replace("/\n{3,}/", "\n\n", $s);

  $lastChar = substr($s, -1);
  if ($lastChar !== "\n" && !empty($s)) {
    $s .= "\n";
  }

  return $s;
}

/**
 * Проверяет URL через cURL и возвращает этап запроса, тайминги и ошибку.
 * Читает максимум первые $limitKb КБ тела и обрывает соединение после этого.
 * Успехом считается финальный HTTP-статус 2xx/3xx.
 */
function checkUrlDiagnostics(string $url, int $limitKb = 50): array
{
  $result = [
    'url' => trim($url),
    'host' => '',
    'scheme' => '',
    'ip' => null,
    'ok' => false,
    'stage' => 'invalid',
    'error' => 'Invalid or unsupported URL',
    'http_code' => null,
    'bytes' => 0,
    'truncated' => false,
    'dns_ok' => false,
    'tcp_ok' => false,
    'tls_ok' => null,
    'http_ok' => false,
    'timings' => [
      'dns_ms' => 0,
      'tcp_ms' => 0,
      'tls_ms' => null,
      'http_ms' => 0,
      'total_ms' => 0,
    ],
  ];

  $normalized = trim($url);
  $parts = $normalized !== '' && strlen($normalized) <= 2048 ? parse_url($normalized) : false;
  $scheme = is_array($parts) && isset($parts['scheme']) ? strtolower($parts['scheme']) : '';
  $host = is_array($parts) && isset($parts['host']) ? $parts['host'] : '';
  if (!in_array($scheme, ['http', 'https'], true) || $host === '') {
    return $result;
  }

  $isHttps = $scheme === 'https';
  $result['url'] = $normalized;
  $result['host'] = $host;
  $result['scheme'] = $scheme;
  $result['error'] = null;

  $limitBytes = $limitKb * 1024;
  $received = 0;
  $statusCode = null;
  $limitReached = false;

  $ch = curl_init($normalized);
  if ($ch === false) {
    $result['stage'] = 'http';
    $result['error'] = 'Failed to initialize cURL';
    return $result;
  }

  curl_setopt_array($ch, [
    CURLOPT_RETURNTRANSFER => false,
    CURLOPT_FOLLOWLOCATION => true,
    CURLOPT_MAXREDIRS => 5,
    CURLOPT_TIMEOUT => 5,
    CURLOPT_CONNECTTIMEOUT => 5,
    // Helpful on embedded/POSIX systems so timeouts don't rely on signals
    CURLOPT_NOSIGNAL => 1,
    CURLOPT_USERAGENT => 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',

    // Читаем статус (последний, с учётом редиректов)
    CURLOPT_HEADERFUNCTION => function ($ch, $header) use (&$statusCode, &$received) {
      if (preg_match('#^HTTP/\d+(?:\.\d+)?\s+(\d+)#', $header, $m)) {
        $statusCode = (int) $m[1];
        $received = 0;
      }
      return strlen($header);
    },

    // Читаем тело, но не сохраняем
    CURLOPT_WRITEFUNCTION => function ($ch, $chunk) use (
      &$received,
      $limitBytes,
      &$limitReached
    ) {
      $len = strlen($chunk);
      if ($len === 0) {
        return 0;
      }
      $remaining = $limitBytes - $received;
      if ($len >= $remaining) {
        $received += max(0, $remaining);
        $limitReached = true;
        return 0;
      }
      $received += $len;
      return $len;
    },

    // Если соединение "подвисло" и не качает — быстрее возвращаемся
    CURLOPT_LOW_SPEED_LIMIT => 1,  // bytes/sec
    CURLOPT_LOW_SPEED_TIME => 10,  // seconds
  ]);

  curl_exec($ch);
  $errno = curl_errno($ch);
  $curlError = curl_error($ch);
  $info = curl_getinfo($ch);

  if ($errno === CURLE_WRITE_ERROR && $limitReached) {
    $errno = 0;
    $curlError = '';
  }

  $timeNamelookup = (float) ($info['namelookup_time'] ?? 0);
  $timeConnect = (float) ($info['connect_time'] ?? 0);
  // TLS time is only exposed via CURLINFO_APPCONNECT_TIME_T (microseconds).
  $timeAppconnect = $isHttps
    ? (float) curl_getinfo($ch, CURLINFO_APPCONNECT_TIME_T) / 1000000
    : 0.0;
  $timeStarttransfer = (float) ($info['starttransfer_time'] ?? 0);
  $dnsMs = (int) round($timeNamelookup * 1000);
  $connectMs = (int) round($timeConnect * 1000);
  $appconnectMs = (int) round($timeAppconnect * 1000);
  $starttransferMs = (int) round($timeStarttransfer * 1000);
  $totalMs = (int) round((float) ($info['total_time'] ?? 0) * 1000);

  // cURL error codes that happen during the TLS handshake/certificate check.
  $tlsErrors = [35, 51, 53, 54, 58, 59, 60, 64, 66, 77, 80, 82, 83, 90, 91, 98];

  if ($errno !== 0) {
    if ($errno === 1 || $errno === 3) {
      $stage = 'invalid';
    } elseif ($errno === 5 || $errno === 6) {
      $stage = 'dns';
    } elseif ($errno === 7) {
      $stage = 'tcp';
    } elseif ($isHttps && in_array($errno, $tlsErrors, true)) {
      $stage = 'tls';
    } elseif ($timeConnect <= 0) {
      $stage = $timeNamelookup > 0 ? 'tcp' : 'dns';
    } elseif ($isHttps && $timeAppconnect <= 0) {
      $stage = 'tls';
    } else {
      $stage = 'http';
    }
  } elseif ($statusCode === null) {
    $stage = 'http';
  } elseif ($statusCode >= 400) {
    $stage = 'http';
  } else {
    $stage = 'done';
  }

  $ok = $errno === 0 && $statusCode !== null && $statusCode >= 200 && $statusCode < 400;
  if ($errno !== 0) {
    if ($curlError === '') {
      $curlError = function_exists('curl_strerror') ? curl_strerror($errno) : 'cURL error ' . $errno;
    }
    $error = $curlError !== '' ? $curlError : 'cURL error ' . $errno;
  } elseif ($statusCode === null) {
    $error = 'No HTTP response';
  } elseif ($statusCode >= 400) {
    $error = 'HTTP ' . $statusCode;
  } else {
    $error = null;
  }

  $stageOrder = [
    'invalid' => -1,
    'dns' => 0,
    'tcp' => 1,
    'tls' => 2,
    'http' => 3,
    'done' => 4,
  ];
  $rank = $stageOrder[$stage];
  $ip = $info['primary_ip'] ?? '';

  $result['ip'] = is_string($ip) && $ip !== '' ? $ip : null;
  $result['ok'] = $ok;
  $result['stage'] = $stage;
  $result['error'] = $error;
  $result['http_code'] = $statusCode;
  $result['bytes'] = $received;
  $result['truncated'] = $limitReached;
  $result['dns_ok'] = $rank >= 1;
  $result['tcp_ok'] = $rank >= 2;
  $result['tls_ok'] = $isHttps ? $rank >= 3 : null;
  $result['http_ok'] = $ok;
  $result['timings'] = [
    'dns_ms' => $dnsMs,
    'tcp_ms' => max(0, $connectMs - $dnsMs),
    'tls_ms' => $isHttps ? max(0, $appconnectMs - $connectMs) : null,
    'http_ms' => max(0, $starttransferMs - ($isHttps ? $appconnectMs : $connectMs)),
    'total_ms' => $totalMs,
  ];

  return $result;
}

function baseFileName(string $filename): string
{
  $filename = basename($filename);
  if (str_ends_with($filename, '.gz')) {
    $filename = substr($filename, 0, -3);
  }
  return $filename;
}

function getFilePath(string $filename): string
{
  $filename = baseFileName($filename);
  if (preg_match('/\.(list|list-opkg|list-old)$/i', $filename)) {
    $path = ROOT_DIR . LISTS_DIR . '/' . basename($filename);
  } else if (preg_match('/\.log$/i', $filename)) {
    $path = ROOT_DIR . LOGS_DIR . '/' . basename($filename);
  } else if (preg_match('/\.lua$/i', $filename)) {
    $path = ROOT_DIR . LUA_DIR . '/' . basename($filename);
  } else {
    $path = ROOT_DIR . CONF_DIR . '/' . basename($filename);
  }
  return $path;
}

function getFiles(string $type = null): array
{
  function getSortPriority(string $filename): int
  {
    $priority = [
      'nfqws2.conf' => -81,
      'nfqws.conf' => -80,
      'user.list' => -64,
      'exclude.list' => -63,
      'auto.list' => -62,
      'ipset.list' => -61,
      'ipset_exclude.list' => -60,
      'nfqws2.log' => -11,
      'nfqws.log' => -10,
      'nfqws2-debug.log' => -9,
      'nfqws-debug.log' => -8,
    ];

    if (array_key_exists($filename, $priority)) {
      return $priority[$filename];
    }
    if (str_ends_with($filename, '.conf')) {
      return -70;
    }
    if (str_ends_with($filename, '.list')) {
      return -50;
    }
    if (str_ends_with($filename, '.lua')) {
      return -30;
    }
    if (str_ends_with($filename, '.log')) {
      return 0;
    }
    return 10;
  }

  $result = [];

  if (empty($type) || $type == 'conf') {
    // GLOB_BRACE is unsupported in openwrt
    $confs = array_filter(glob(ROOT_DIR . CONF_DIR . '/*'), function ($file) {
      return is_file($file) && preg_match('/\.(conf|conf-opkg|conf-old|apk-new)$/i', $file);
    });
    $baseConfs = array_map(fn($file) => baseFileName($file), $confs);
    $result = array_merge($result, $baseConfs);
  }

  if (empty($type) || $type == 'list') {
    // GLOB_BRACE is unsupported in openwrt
    $lists = array_filter(glob(ROOT_DIR . LISTS_DIR . '/*'), function ($file) {
      return is_file($file) && preg_match('/\.(list|list\.gz|list-opkg|list-old)$/i', $file);
    });
    $baseLists = array_map(fn($file) => baseFileName($file), $lists);
    $result = array_merge($result, $baseLists);
  }

  if (empty($type) || $type == 'log') {
    // GLOB_BRACE is unsupported in openwrt
    $logs = array_filter(glob(ROOT_DIR . LOGS_DIR . '/nfqws*'), function ($file) {
      return is_file($file) && preg_match('/\.log$/i', $file);
    });
    $baseLogs = array_map(fn($file) => baseFileName($file), $logs);
    $result = array_merge($result, $baseLogs);
  }

  if (NFQWS2 && $type === 'strategy') {
    // Blobs are dependencies, not editable files in the file browser.
    $blobs = array_filter(glob(ROOT_DIR . CONF_DIR . '/blobs/*.bin'), 'is_file');
    $result = array_map('basename', $blobs);
  }

  if (NFQWS2 && (empty($type) || $type === 'lua' || $type === 'strategy')) {
    // GLOB_BRACE is unsupported in openwrt
    $luas = array_filter(glob(ROOT_DIR . LUA_DIR . '/*'), function ($file) {
      return is_file($file) && preg_match('/\.(lua|lua\.gz)$/i', $file);
    });
    $baseLuas = array_map(fn($file) => baseFileName($file), $luas);
    $result = array_merge($result, $baseLuas);
  }

  usort($result, fn($a, $b) => getSortPriority($a) - getSortPriority($b));

  return $result;
}

function getFileContent(string $filename): string
{
  $path = getFilePath($filename);

  if (file_exists($path)) {
    return file_get_contents($path);
  } else if (file_exists($path . '.gz')) {
    return file_get_contents('compress.zlib://' . $path . '.gz');
  }
  return '';
}

function getLogContent(string $filename): string
{
  $path = ROOT_DIR . LOGS_DIR . '/' . baseFileName($filename);
  $fh = @fopen($path, 'rb');
  if ($fh === false) {
    return '';
  }

  $size = fstat($fh)['size'];
  $tailed = $size > LOG_TAIL_BYTES;
  if ($tailed) {
    // Include the preceding byte to preserve a line starting exactly at the boundary.
    fseek($fh, $size - LOG_TAIL_BYTES - 1);
  }
  $content = (string) stream_get_contents($fh, min($size, LOG_TAIL_BYTES + 1));
  fclose($fh);

  if ($tailed) {
    $nl = strpos($content, "\n");
    $content = $nl === false ? '' : substr($content, $nl + 1);
  }

  if ($content === '') {
    return '';
  }

  $length = strlen($content);
  $end = str_ends_with($content, "\n") ? $length - 1 : $length;
  $result = '';
  do {
    // Search backwards from the byte before the current line end.
    $nl = $end > 0 ? strrpos($content, "\n", $end - 1 - $length) : false;
    $start = $nl === false ? 0 : $nl + 1;
    $result .= substr($content, $start, $end - $start) . "\n";
    $end = $nl;
  } while ($nl !== false);

  return $result;
}

function createFile(string $filename): bool
{
  $base = baseFileName($filename);
  $stem = pathinfo($base, PATHINFO_FILENAME);
  if ($base === '' || $base === '.' || $base === '..' || trim($stem) === '') {
    return false;
  }
  if (!preg_match('/^[a-zA-Z0-9_-]+$/', $stem)) {
    return false;
  }
  $path = getFilePath($filename);
  if (file_exists($path)) {
    return false;
  }
  return file_put_contents($path, '') !== false;
}

function saveFile(string $filename, string $content): bool
{
  $path = getFilePath($filename);
  return file_put_contents($path, normalizeString($content)) !== false;
}

function removeFile(string $filename): bool
{
  $path = getFilePath($filename);
  if (file_exists($path)) {
    return unlink($path);
  } else {
    return false;
  }
}

function nfqwsServiceStatus(): array
{
  $output = null;
  $path = ROOT_DIR . "/etc/init.d/" . SCRIPT_NAME;
  if (!file_exists($path)) {
    return array('service' => false, 'status' => 1);
  }

  exec($path . " status", $output);
  $running = str_contains($output[0] ?? '', 'is running');
  return array('service' => $running, 'status' => 0);
}

function nfqwsServiceAction(string $action): array
{
  $output = null;
  $retval = null;
  exec(ROOT_DIR . "/etc/init.d/" . SCRIPT_NAME . " $action", $output, $retval);
  return array('output' => $output, 'status' => $retval);
}

function nfqwsInstalledVersionOpkg(): string
{
  $output = null;
  if (NFQWS2) {
    exec("opkg status nfqws2-keenetic | awk -F': ' '/^Version:/ {print $2}'", $output);
  } else {
    exec("opkg status nfqws-keenetic | awk -F': ' '/^Version:/ {print $2}'", $output);
  }
  return $output[0] ?? '';
}

function nfqwsInstalledVersionApk(): string
{
  $output = null;
  if (NFQWS2) {
    exec("apk list --installed nfqws2-keenetic | awk -F'nfqws2-keenetic-| ' '{print $2}'", $output);
  } else {
    exec("apk list --installed nfqws-keenetic | awk -F'nfqws-keenetic-| ' '{print $2}'", $output);
  }
  return $output[0] ?? '';
}


function nfqwsInstalledVersion(): string
{
  return file_exists('/usr/bin/apk') ? nfqwsInstalledVersionApk() : nfqwsInstalledVersionOpkg();
}

function authenticate($username, $password): bool
{
  $passwdFile = ROOT_DIR . '/etc/passwd';
  $shadowFile = ROOT_DIR . '/etc/shadow';

  $users = file(file_exists($shadowFile) ? $shadowFile : $passwdFile);
  $user = preg_grep("/^" . preg_quote($username, '/') . ":/", $users);

  if ($user) {
    list(, $passwdInDB) = explode(':', array_pop($user));
    if (empty($passwdInDB)) {
      return empty($password);
    }
    if (hash_equals(crypt($password, $passwdInDB), $passwdInDB)) {
      return true;
    }
  }

  return false;
}

function main(): void
{
  if (!isset($_SERVER['REQUEST_METHOD']) || $_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(302);
    header('Location: index.html');
    exit();
  }

  if (!is_string($_POST['cmd'] ?? null)) {
    http_response_code(400);
    exit();
  }

  // A config warning printed before the headers would prevent the 401 response.
  $config = @parse_ini_file(CONF_FILE, true, INI_SCANNER_TYPED);
  $authEnabled = ($config['auth']['enabled'] ?? true) !== false;

  session_set_cookie_params(['httponly' => true, 'samesite' => 'Strict']);
  session_start();
  if ($authEnabled && (!isset($_SESSION['auth']) || !$_SESSION['auth'])) {
    if ($_POST['cmd'] !== 'login' || !isset($_POST['user']) || !isset($_POST['password']) || !authenticate($_POST['user'], $_POST['password'])) {
      http_response_code(401);
      exit();
    } else {
      $_SESSION['auth'] = true;
    }
  }

  $requiredParams = array(
    'filecontent' => array('filename'),
    'filecreate' => array('filename'),
    'filesave' => array('filename', 'content'),
    'fileremove' => array('filename'),
    'check' => array('url'),
    'install' => array('package', 'version'),
  );
  foreach ($requiredParams[$_POST['cmd']] ?? array() as $param) {
    if (!is_string($_POST[$param] ?? null)) {
      http_response_code(400);
      exit();
    }
  }

  switch ($_POST['cmd']) {
    case 'status':
      $status = nfqwsServiceStatus();
      $response = array('status' => $status['status'], 'service' => $status['service'], 'nfqws2' => NFQWS2, 'version' => nfqwsInstalledVersion(), 'anonym' => !$authEnabled);
      break;

    case 'filenames':
      $files = getFiles($_POST['type'] ?? null);
      $response = array('status' => 0, 'files' => $files);
      break;

    case 'filecontent':
      if (str_ends_with($_POST['filename'], '.log')) {
        $content = getLogContent($_POST['filename']);
      } else {
        $content = getFileContent($_POST['filename']);
      }
      $response = array('status' => 0, 'content' => $content, 'filename' => $_POST['filename']);
      break;

    case 'filecreate':
      $result = createFile($_POST['filename']);
      $response = array('status' => $result ? 0 : 1, 'filename' => $_POST['filename']);
      break;

    case 'filesave':
      $result = (!NFQWS2 || baseFileName($_POST['filename']) !== 'nfqws2.conf' || installStrategyFiles($_POST['content']))
        && saveFile($_POST['filename'], $_POST['content']);
      $response = array('status' => $result ? 0 : 1, 'filename' => $_POST['filename']);
      break;

    case 'fileremove':
      $result = removeFile($_POST['filename']);
      $response = array('status' => $result ? 0 : 1, 'filename' => $_POST['filename']);
      break;

    case 'restart':
    case 'stop':
    case 'start':
      $response = nfqwsServiceAction($_POST['cmd']);
      break;

    case 'install':
      $response = installPackageAction($_POST['package'], $_POST['version']);
      break;

    case 'login':
      $response = array('status' => 0);
      break;

    case 'logout':
      $_SESSION['auth'] = false;
      $response = array('status' => 0);
      break;

    case 'check':
      $check = checkUrlDiagnostics($_POST['url']);
      $response = array('status' => 0, 'result' => $check['ok'], 'check' => $check);
      break;

    default:
      http_response_code(405);
      exit();
  }

  header('Content-Type: application/json; charset=utf-8');
  http_response_code(200);
  echo json_encode($response);
  exit();
}

main();
