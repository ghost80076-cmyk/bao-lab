const {test,expect}=require('@playwright/test');
const fs=require('node:fs/promises');
const row=id=>({id,pr_number:id+500,work_id:'work-'+id,author_id:'writer',published_version:1,status:'pending_review',submitted_at:'2026-10-20 00:00:00',snapshot_json:'PRIVATE_PROMPT',admin_token:'PRIVATE_CREDENTIAL'});
test('admin downloads complete metadata and refuses failed partial export',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 let failSecond=false,exportCalls=0;const methods=[];
 await page.route('https://api.yorubay.com/**',route=>{
  const request=route.request(),url=new URL(request.url());methods.push(request.method());
  let body={};
  if(url.pathname==='/admin/players')body={players:[]};
  if(url.pathname==='/admin/characters/license-submissions'){
   exportCalls++;expect(request.headers().authorization).toBe('Bearer fixture-admin-token');
   const after=Number(url.searchParams.get('after_id'));
   if(after&&failSecond)return route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'PRIVATE_BACKEND_ERROR'})});
   if(after)expect(url.searchParams.get('as_of_id')).toBe('101');
   body={schema_version:1,rows:after?[row(101)]:Array.from({length:100},(_,i)=>row(i+1)),as_of_id:101,has_more:!after,next_after_id:after?null:100,captured_at:'2026-10-20T00:00:00.000Z'};
  }
  return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)});
 });
 await page.goto('./admin-wallet.html');
 await page.getByText('投稿紀錄核對',{exact:true}).click();
 await page.getByRole('button',{name:'下載投稿核對資料'}).click();
 await expect(page.locator('#publication-export-message')).toContainText('請先完成管理員驗證');expect(exportCalls).toBe(0);
 await page.locator('#admin-token').fill('fixture-admin-token');await page.locator('#connect').click();
 await expect(page.locator('#connect-message')).toContainText('管理員驗證成功');
 let downloads=0;page.on('download',()=>downloads++);
 const promise=page.waitForEvent('download');await page.locator('#publication-export').click();const file=await promise;
 const content=await fs.readFile(await file.path(),'utf8'),data=JSON.parse(content);
 expect(data.complete).toBe(true);expect(data.rows).toHaveLength(101);expect(data.as_of_id).toBe(101);
 expect(content).not.toMatch(/PRIVATE_|fixture-admin-token|snapshot_json|admin_token/);
 await expect(page.locator('#publication-export-message')).toContainText('101 筆投稿紀錄');
 failSecond=true;await page.locator('#publication-export').click();
 await expect(page.locator('#publication-export-message')).toContainText('匯出失敗，沒有產生檔案');
 await expect(page.locator('#publication-export')).toBeEnabled();expect(downloads).toBe(1);expect(exportCalls).toBe(4);
 await expect(page.locator('#publication-export-message')).not.toContainText('PRIVATE_');
 expect(methods.every(method=>method==='GET')).toBe(true);
 await page.locator('#publication-export').scrollIntoViewIfNeeded();
 await page.screenshot({path:test.info().outputPath('publication-export-mobile.png')});
});


test('P5b official notice review journey never publishes directly',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 const empty={version:1,items:[]};
 const {createHash}=require('node:crypto');
 const baseDigest=createHash('sha256').update(JSON.stringify(empty)).digest('hex');
 let mode='conflict',posts=[],publicReads=0;
 await page.route('**/data/platform-notices.json',route=>{
   publicReads++;expect(route.request().headers().authorization).toBeUndefined();
   return route.fulfill({json:empty});
 });
 await page.route('https://api.yorubay.com/**',route=>{
   const req=route.request(),path=new URL(req.url()).pathname;
   const headers={'access-control-allow-origin':'*','access-control-allow-headers':'authorization,content-type','access-control-allow-methods':'GET,POST,OPTIONS'};
   if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
   if(req.method()==='POST'){
     expect(path).toBe('/admin/notices/publish-pr');
     expect(req.headers().authorization).toBe('Bearer notice-test-admin');
     const body=req.postDataJSON();posts.push(body);
     expect(Object.keys(body).sort()).toEqual(['base_digest','feed','public_confirmed']);
     expect(body.base_digest).toBe(baseDigest);expect(body.public_confirmed).toBe(true);
     expect(body.feed.items).toHaveLength(1);
     expect(body.feed.items[0].title).toBe('合成公告');
     expect(body.feed.items[0].body).toBe('<img src=x onerror=alert(1)> 公開測試');
     expect(JSON.stringify(body)).not.toContain('notice-test-admin');
     if(mode==='conflict')return route.fulfill({status:409,headers,json:{error:'notice_base_changed'}});
     if(mode==='unknown')return route.fulfill({status:502,headers,json:{error:'notice_review_outcome_unknown'}});
     return route.fulfill({status:201,headers,json:{created:true,pr_number:123,pr_url:'https://example.invalid/untrusted'}});
   }
   return route.fulfill({headers,json:path==='/admin/players'?{players:[]}:{providers:[],routes:[]}});
 });
 await page.goto('/admin-wallet.html');
 const panel=page.locator('#admin-public-notices'),publish=panel.locator('#notice-publish-pr'),status=panel.locator('#notice-status');
 await expect(publish).toBeDisabled();expect(publicReads).toBe(0);
 await panel.locator('#notice-load').click();
 await expect(status).toContainText('已讀取 0 筆');
 const add=async()=>{
   await panel.locator('[name="title"]').fill('合成公告');
   await panel.locator('[name="body"]').fill('<img src=x onerror=alert(1)> 公開測試');
   await panel.getByRole('button',{name:'加入公告草稿'}).click();
   await expect(panel.locator('#notice-draft-list')).toContainText('合成公告');
   await expect(panel.locator('#notice-draft-list img')).toHaveCount(0);
 };
 await add();await publish.click();await expect(status).toContainText('請先完成管理員驗證');expect(posts).toHaveLength(0);
 await page.locator('#admin-token').fill('notice-test-admin');await page.locator('#connect').click();
 await expect(page.locator('#connect-message')).toContainText('管理員驗證成功');
 page.once('dialog',d=>d.dismiss());await publish.click();expect(posts).toHaveLength(0);
 page.once('dialog',d=>d.accept());await publish.click();await expect(status).toContainText('公開公告已變更');
 await expect(panel.locator('#notice-export')).toBeEnabled();await expect(publish).toBeEnabled();
 mode='unknown';page.once('dialog',d=>d.accept());await publish.click();
 await expect(status).toContainText('可能已建立 PR');await expect(publish).toBeDisabled();expect(posts).toHaveLength(2);
 // Reload is explicit, and the public feed remains unchanged by a review request.
 page.once('dialog',d=>d.accept());await panel.locator('#notice-load').click();
 await expect(status).toContainText('已讀取 0 筆');await add();mode='success';
 page.once('dialog',d=>d.accept());await publish.click();
 await expect(status).toContainText('尚未發布');await expect(publish).toBeDisabled();
 await expect(panel.getByRole('link',{name:'審核 PR #123'})).toHaveAttribute('href','https://github.com/ghost80076-cmyk/bao-lab/pull/123');
 expect(posts).toHaveLength(3);expect(publicReads).toBe(2);
 await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});
