<?php

if (isset($_SERVER['REQUEST_METHOD'])) {
  http_response_code(404);
  exit;
}

$configFile = str_starts_with(__DIR__, '/opt/') ? '/opt/etc/nfqws_web.conf' : '/etc/nfqws_web.conf';
$config = @parse_ini_file($configFile, true, INI_SCANNER_RAW);
$value = $config['web']['port'] ?? '';
$port = is_string($value) && preg_match('/^[0-9]+$/D', $value) ? (int) $value : 0;
if ($port < 1 || $port > 65535 || $port === 8088) {
  $port = 90;
}

printf('var.nfqws_port = "%d"' . PHP_EOL, $port);
