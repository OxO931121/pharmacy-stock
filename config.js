/* 後台網址：Apps Script 用 API_ONLY = true 部署出來的那個 /exec。api＝正式版；apiTest 在這裡用不到，測試版一律在 test/ */
'use strict';
const CONFIG = {
  api: 'https://script.google.com/macros/s/AKfycbw0cnSGi3YeWnjVVjoiGg08ak4Yb3f0qoUEtrLY7CmQ0kWGPrvtYhjcuKL-QOIQVsoiKg/exec',
  apiTest: 'https://script.google.com/macros/s/AKfycbz6n-iFspgaJeCduh_BbuEsiObW6G1BE8udZYIGwTRx_YcECyiBxlN4O_Ok5zJqlsk/exec',
  // V2.XX.XXX：XX＝V2 的第幾版，XXX＝總版本號（54＋XX＋發過的測試版數）。sw.js 的 V 要一起改
  version: 'V2.26.088',
};
