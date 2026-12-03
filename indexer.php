<?php
  /*
   * Indexation serveur avec Flexsearch
   * Ce script doit être appelé dans un templates Lodelscript.
   * Le log et le code de retour de l'opération sont enregistré dans $context["indexer_output"] et $context["indexer_exitcode"].
   * Il accepte les paramètres suivants (dans $_GET et $context) :
   * @param {boolean} [buildindex] - Force la génération des index sans vérifier les dates d'expiration.
   * @param {string} [force] - Contourner le lockfile.
   * @param {string} [auth] - Header "Authorization" des requêtes vers le site, sous la forme user@password.
   */

  function build_index($context, $searchConfig, $sitePath, $siteUrl) {
    $nodeBinary = escapeshellarg($searchConfig['build']['nodepath']);
    $scriptPath = escapeshellarg($sitePath . '/tpl/scripts/build-index.js');

    $arg = $siteUrl;
    if (isset($context['auth'])) {
      $arg = preg_replace('/^(https?:\/\/)/i', '$1' . $context['auth'] . '@', $arg);
    }
    $arg = escapeshellarg($arg);

    if (isset($context['force'])) {
      $arg = $arg . ' --force';
    }

    $output = [];
    $exitCode = 0;
    $command = "cd $sitePath/tpl && $nodeBinary $scriptPath $arg 2>&1";
    exec(
      $command,
      $output,
      $exitCode
    );

    $result = array(
      'built' => true,
      'output' => implode("<br>", $output),
      'exitcode' => $exitCode
    );
    return $result;
  }

  // Récupération de la configuration et calcul des chemins
  $searchConfig = $context['searchconfig'];
	$sitePath = getcwd();
  $lodelPath = realpath($sitePath . '/..');
  $siteName = $context['site'];
  $siteUrl = $context['siteurl'];

  $searched = array('$SITEURL', '$SITEPATH', '$LODELPATH', '$SITENAME');
  $replacements = array($siteUrl, $sitePath, $lodelPath, $siteName);
  $indexPath = str_replace($searched, $replacements, $searchConfig['index']['path']);

  // Possibilité pour les utilisateurs connectés de forcer la génération
  if (isset($context['lodeluser']['rights']) && $context['lodeluser']['rights'] >= LEVEL_REDACTOR && isset($context['buildindex'])) {
    return build_index($context, $searchConfig, $sitePath, $siteUrl);
  }

  // Sinon tester les dates de dernière génération et de dernière modification sur le site
  $lastindex = filemtime($indexPath);
  $lastupd = $context['lastupd'];
  $period = $searchConfig['build']['period'];
  $now = time();

  if ($lastupd >= $lastindex && $now > $lastindex + $period) {
    return build_index($context, $searchConfig, $sitePath, $siteUrl);
  }

  $result = array(
    'built' => false
  );
  return $result;
?>
