import { expect,test } from '@playwright/test';

test('open, flip, close and cancel close',async({page})=>{
  await page.goto('/'); await page.getByRole('heading',{name:'Your Photobook'}).click();
  await expect(page.getByText('Add a photo or video')).toBeVisible();
  await page.getByRole('button',{name:'›'}).click(); await page.getByRole('button',{name:'Close book'}).click();
  await page.getByRole('button',{name:'›'}).click(); await expect(page.getByText('Add a photo or video')).toBeVisible();
});

test('add a photo, resize it and add then delete a sticker',async({page})=>{
  await page.goto('/'); await page.getByRole('heading',{name:'Your Photobook'}).click();
  await page.getByText('Add a photo or video').click();
  await page.locator('#media-picker').setInputFiles({name:'memory.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jK6sAAAAASUVORK5CYII=','base64')});
  await page.getByRole('button',{name:'Add as-is'}).click();
  const item=page.locator('[data-item]').first(); await item.locator('[data-corner="br"]').dragTo(item,{force:true});
  await page.getByRole('button',{name:'Stickers'}).click(); await page.getByRole('button',{name:/Add CD 01/}).click();
  const sticker=page.locator('[data-item]').last(); await sticker.click(); await page.getByRole('button',{name:'Delete'}).click(); await page.getByRole('button',{name:'Tap again to delete'}).click();
  await expect(page.locator('[data-item]')).toHaveCount(1);
});
