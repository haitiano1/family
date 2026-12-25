<?php
declare(strict_types=1);
if (PHP_SAPI!=='cli') {http_response_code(404);exit;}
require __DIR__.'/runtime.php';familyRuntimeEnter();
require __DIR__.'/core.php';require __DIR__.'/business.php';require __DIR__.'/audit.php';require __DIR__.'/lookup.php';
try {$db=db(config());beginAudit($db,'Tự động lưu trữ','Hệ thống');sweep($db);finishAudit();echo "Family archive check complete.\n";}
catch (Throwable $e) {finishAudit(false);fwrite(STDERR,"Family archive check failed; verify configuration.\n");exit(1);}
// Sao lưu tự động (0.76.0): a Cron job that runs this file every hour sends the day's backup on time.
try {if(lookupBackupTick($db))echo "Family backup sent to Telegram.\n";}
catch (Throwable $e) {fwrite(STDERR,"Family backup check failed; verify configuration.\n");}
