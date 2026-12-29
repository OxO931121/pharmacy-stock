# 庫存管理（網頁）

手機盤點用的網頁。只有畫面在這裡；資料在 Google 試算表，透過 Apps Script 後台讀寫，需要連結裡的密鑰才能使用。
**密鑰和庫存資料都不要放進這個公開的 repo。**

| 檔案 | 內容 |
|---|---|
| `config.js` | 後台網址、版本 |
| `app.js` | 連線、送出佇列（斷線會留著重送）、藥品盤點、綁條碼、換店 |
| `map.js` | 移動架位置圖 |
| `prod.js` | 商品效期 |
| `scan.js` | 鏡頭掃碼 |
| `guide.js` | 第一次使用的引導 |
| `theme.js` | 自動／淺色／深色 |
| `ui.js`、`app.css` | 共用元件、樣式與動畫 |
| `logic.js` | 效期、算式、條碼規則（和 Apps Script 相同，要一起改） |
| `sw.js` | 離線快取。**改了任何檔案都要把裡面的 `V` 和 `config.js` 的版本改成新版號（V2.01、V2.02…）**，手機才會拿到新版 |

掃碼使用 [ZXing](https://github.com/zxing-js/library)（Apache-2.0）。
