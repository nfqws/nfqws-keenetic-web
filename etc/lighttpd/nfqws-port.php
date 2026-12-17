<?php

$config = @parse_ini_file(dirname(__DIR__) . '/nfqws_web.conf', true, INI_SCANNER_RAW);
$value = $config['web']['port'] ?? '';
$port = is_string($value) && preg_match('/^[0-9]+$/D', $value) ? (int) $value : 0;
if ($port < 1 || $port > 65535 || $port === 8088) {
  $port = 90;
}

printf('var.nfqws_port = "%d"' . PHP_EOL, $port);
