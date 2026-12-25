<?php
declare(strict_types=1);
// Repo riêng tư (0.76.1): Cập nhật một chạm with a read-only GitHub token, run by test/updater-token.test.js.
// The token goes only to api.github.com and the release files come through the API asset endpoint; without a token
// nothing changes (same public download links as before).
require dirname(__DIR__).'/hosting/php/family-private/updater.php';
function check(bool $ok,string $message): void {if(!$ok){fwrite(STDERR,"FAIL: $message\n");exit(1);}}
$root=sys_get_temp_dir().'/family-updater-'.bin2hex(random_bytes(4));mkdir($root.'/private',0700,true);mkdir($root.'/public',0700,true);
file_put_contents($root.'/private/version.json',json_encode(['version'=>'0.76.0','schema'=>8,'protocol'=>1]));
$repo=FamilyUpdater::REPOSITORY;$token='github_pat_'.str_repeat('A1b2',20);
$manifest=['format'=>'family-php-release','protocol'=>1,'version'=>'0.76.1','min_php'=>'8.1.0','schema'=>8,'size'=>123,'sha256'=>str_repeat('a',64),'url'=>"https://github.com/$repo/releases/download/v0.76.1/family-php-release.zip"];
$release=['draft'=>false,'prerelease'=>false,'tag_name'=>'v0.76.1','body'=>'Bản thử.','assets'=>[
    ['name'=>'family-latest.json','browser_download_url'=>"https://github.com/$repo/releases/download/v0.76.1/family-latest.json",'url'=>"https://api.github.com/repos/$repo/releases/assets/101"],
    ['name'=>'family-php-release.zip','browser_download_url'=>"https://github.com/$repo/releases/download/v0.76.1/family-php-release.zip",'url'=>"https://api.github.com/repos/$repo/releases/assets/102"]]];
$calls=[];
$fetch=function(string $url,int $limit,bool $binary=false)use(&$calls,$release,$manifest,$repo){$calls[]=[$url,$binary];
    if($url==="https://api.github.com/repos/$repo/releases/latest")return json_encode($release);
    if(str_ends_with($url,'/assets/101')||str_ends_with($url,'family-latest.json'))return json_encode($manifest);
    if(str_ends_with($url,'/assets/102')||str_ends_with($url,'family-php-release.zip'))return 'not the real zip';
    throw new RuntimeException('Unexpected URL '.$url);
};
$call=fn(object $o,string $method,...$args)=>(new ReflectionMethod($o,$method))->invoke($o,...$args);
// Public repo, no token: the same links as before.
$public=new FamilyUpdater($root.'/private',$root.'/public',['access_password'=>'x'],$fetch);
$public->check();check(array_column($calls,0)===["https://api.github.com/repos/$repo/releases/latest","https://github.com/$repo/releases/download/v0.76.1/family-latest.json"],'public links');
check(json_decode(file_get_contents($root.'/private/.updates/latest.json'),true)['asset']==='','no asset link kept without a token');
check(!str_contains(implode("\n",$call($public,'headers',"https://api.github.com/repos/$repo/releases/latest",false)),'Authorization'),'no token, no header');
// Private repo, token set: API asset endpoint, as files (octet-stream).
$calls=[];$private=new FamilyUpdater($root.'/private',$root.'/public',['access_password'=>'x','github_token'=>$token],$fetch);
$private->check();check(array_column($calls,0)===["https://api.github.com/repos/$repo/releases/latest","https://api.github.com/repos/$repo/releases/assets/101"]&&$calls[1][1]===true,'asset endpoint with a token');
$cache=json_decode(file_get_contents($root.'/private/.updates/latest.json'),true);check($cache['asset']==="https://api.github.com/repos/$repo/releases/assets/102",'zip asset kept');
check(!str_contains(file_get_contents($root.'/private/.updates/latest.json'),$token),'token not written to disk');
$calls=[];mkdir($root.'/stage',0700);
try{$call($private,'stage',$cache['release'],$root.'/stage',$cache['asset']);check(false,'a wrong zip is refused');}catch(FamilyUpdateError $e){check(str_contains($e->getMessage(),'không khớp mã kiểm tra'),'checksum still checked');}
check($calls===[["https://api.github.com/repos/$repo/releases/assets/102",true]],'zip through the asset endpoint');
// The token goes to api.github.com only, never to the download hosts GitHub redirects to.
$api=$call($private,'headers',"https://api.github.com/repos/$repo/releases/assets/102",true);
check(in_array('Authorization: Bearer '.$token,$api,true)&&in_array('Accept: application/octet-stream',$api,true),'token and file header for the API');
foreach(['https://objects.githubusercontent.com/x','https://release-assets.githubusercontent.com/x',"https://github.com/$repo/releases/download/v0.76.1/family-php-release.zip"] as $u)check(!str_contains(implode("\n",$call($private,'headers',$u,true)),'Authorization'),'no token for '.$u);
// An asset link of another repo is not used; a malformed token is refused with a clear message.
check($call($private,'assetUrl','https://api.github.com/repos/someone/else/releases/assets/102')==='','other repo refused');
$bad=new FamilyUpdater($root.'/private',$root.'/public',['access_password'=>'x','github_token'=>'not-a-token'],$fetch);
try{$bad->check();check(false,'bad token refused');}catch(FamilyUpdateError $e){check(str_contains($e->getMessage(),'github_token')&&!str_contains($e->getMessage(),'not-a-token'),'bad token message');}
echo "ok\n";
