<?php

function installStrategyFiles(string $content): bool
{
  $content = preg_replace('/^[ \t]*#[^\n]*/m', '', $content);
  preg_match_all('~(?:/opt)?/etc/nfqws2/lists/([a-zA-Z0-9_.-]+\.list)(?=[\s"\x27]|$)~', $content, $matches);

  foreach (array_unique($matches[1]) as $name) {
    $source = __DIR__ . '/strategies/lists/' . $name;
    if (!is_file($source)) {
      continue;
    }

    $target = ROOT_DIR . '/etc/nfqws2/lists/' . $name;
    if (is_file($target)) {
      continue;
    }

    $temp = tempnam(dirname($target), '.nfqws-list-');
    if ($temp === false) {
      return false;
    }

    try {
      if (!copy($source, $temp)) {
        return false;
      }

      // Publish the complete file without replacing a concurrently installed list.
      if (!chmod($temp, 0644) || (!@link($temp, $target) && !is_file($target))) {
        return false;
      }
    } finally {
      unlink($temp);
    }
  }

  return true;
}
