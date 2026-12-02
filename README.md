# HyperFile
专为Youdao词典笔设备设计的文件管理App.

支持局域网 Web 端文件上传与下载、本地文件管理和应用管理。网页的“应用管理”可启动已安装应用、按应用清单权限卸载，以及上传并安装 AMR；设备端在“应用”板块管理已安装应用，卸载入口仅对清单明确支持卸载的应用开放。应用列表从 `/userdisk/miniapp/data/mini_app/pkg/packages.json` 读取，安装、启动和卸载均通过 `miniapp_cli` 执行。

(C)2026, CoraTech Workspace
