/* 測試版（test/ 目錄）。後台網址：Apps Script 用 API_ONLY = true 部署出來的那個 /exec。api＝正式版，apiTest＝測試版（連結有 &t=1） */
'use strict';
const CONFIG = {
  api: 'https://script.google.com/macros/s/AKfycbw0cnSGi3YeWnjVVjoiGg08ak4Yb3f0qoUEtrLY7CmQ0kWGPrvtYhjcuKL-QOIQVsoiKg/exec',
  apiTest: 'https://script.google.com/macros/s/AKfycbz6n-iFspgaJeCduh_BbuEsiObW6G1BE8udZYIGwTRx_YcECyiBxlN4O_Ok5zJqlsk/exec',
  // V2.XX.XXX：XX＝V2 的第幾版，XXX＝總版本號（54＋XX）。sw.js 的 V 要一起改
  // 測試版：正式版的版號後面加 .T1、.T2…（例：以 V2.20.074 為基礎的第 1 個測試版＝V2.20.074.T1）
  version: 'V2.22.083.T1',
  test: true, // 這個目錄（test/）永遠是測試版，只連測試用副本
  hold: !document.querySelector('meta[name=ps-test]'), // 正式版的離線快取先給了它自己的首頁：等測試版的裝好，會自動重新載入
};
