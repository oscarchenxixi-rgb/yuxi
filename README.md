# FlowViz 流场可视化前端

基于《代码规范.pdf》和《基于流体仿真数据的三维 Web 可视化交互平台 PRD.pdf》的 Vue 3 前端联调版本。

---

## 本地运行

在仓库根目录使用 Node.js 24 执行以下命令，然后打开终端显示的本地地址。

**终端执行命令如下，前提是安装了node环境**

```bash
git clone https://github.com/oscarchenxixi-rgb/yuxi.git yuxi
cd yuxi
npm ci
npm run dev
```

验证生产构建可执行 `npm run build`，再执行 `npm run preview` 并访问 `http://localhost:4173/`。

执行 `npm test` 可检查三个案例的九个 CFD 参考文件。

交付前的真实页面验收脚本是 `scripts/browser-check.mjs`，用系统 Edge 跑，检查数据来源徽标、截图与数据导出、云端不可用时的回退提示：

```bash
npm i --no-save playwright-core   # 只用于本地验收，不写进 package.json
npm run build && npm run preview
node scripts/browser-check.mjs http://localhost:4173
```

脚本会自动探测目标站点的路由形态。GitHub Pages 用哈希路由，本地要复现同样行为时用 `VITE_ROUTER_MODE=hash npm run build && npm run preview`。

---

## 页面清单

- 首页：`/`
- 项目介绍：`/project`
- 案例库：`/cases`，支持关键词搜索、误差筛选、排序和案例指标对比
- 案例详情：`/cases/0415`, `/cases/0577`, `/cases/0072`
- 参数配置：`/simulation?case=0415`
- 三维预览：`/visualization` 默认显示合成样例。进入 `/visualization?case=0415` 后，可以切换 CFD 案例和物理场，并使用「三个案例统一」量程比较颜色。
- 关于我们：`/about`
- 404：`/404`

---

## 构建与服务器部署

PR、`main` 和 `linxi` 的推送会触发 GitHub Actions 构建，成功后可从对应运行下载 `linxi-website`。向包含工作流的提交推送 `linxi-v*` 标签时，工作流会创建预发布版本并附上 `linxi-website.zip`。

GitHub Pages 使用哈希路由。分享案例或三维页面时，使用带 `#/` 的地址，例如 `https://oscarchenxixi-rgb.github.io/yuxi/#/visualization?case=0577`。部署后工作流会检查首页资源和九个参考数据文件。

---

### 部署到域名根目录

1. 执行 `npm run build` 后上传 `dist/` **里面的文件**，或下载 Release 的 `linxi-website.zip` 并解压到服务器网站根目录。以下示例使用 `/var/www/flowviz`，该目录应直接包含 `index.html` 和 `assets/`。
2. 在 Nginx 中配置站点。将 `flowviz.example.com` 替换为服务器的实际域名或 IP。

   ```nginx
   server {
       listen 80;
       server_name flowviz.example.com;
       root /var/www/flowviz;
       index index.html;

       location /assets/ {
           try_files $uri =404;
       }

       location / {
           try_files $uri $uri/ /index.html;
       }
   }
   ```

3. 运行 `sudo nginx -t` 检查配置，再运行 `sudo systemctl reload nginx`。在浏览器打开 `http://flowviz.example.com/`，随后直接打开并刷新 `http://flowviz.example.com/cases/0415`，验证子页面也能打开。

---

### 部署到已有站点的子目录

如果希望从 `http://flowviz.example.com/flowviz/` 访问，先以对应的基础路径重新构建。

```bash
npm run build -- --base=/flowviz/
```

例如，已有站点的 `root` 为 `/var/www/html` 时，将 `dist/` 的内容放到 `/var/www/html/flowviz/`，并在同一个 Nginx `server` 块加入以下配置。

```nginx
location = /flowviz {
    return 301 /flowviz/;
}

location /flowviz/assets/ {
    try_files $uri =404;
}

location /flowviz/ {
    try_files $uri $uri/ /flowviz/index.html;
}
```

重载后访问 `http://flowviz.example.com/flowviz/`。再直接打开并刷新 `http://flowviz.example.com/flowviz/simulation?case=0577`，确认案例与静态资源都能加载。

---

## 与其他组员集成

1. 数据组给出正式案例 JSON 后，将 `caseInfo.parameterSchema` 中的演示占位参数替换为真实 JSON 中 `presets` 和 `fields` 的字段结构；不要自行造数据。改动字段前应先与团队确认接口契约。
2. Mock 组的云端接口已接入（见 `docs/MOCK_API.md`）。仿真提交走 `src/services/flowApi.js` 的 `submitTask()`，页面适配层是 `src/services/demoCaseService.js` 的 `submitSimulationPreview()`。任务状态页与结果页仍交给其他组员维护。
3. 三维预览默认显示合成样例。从案例详情进入预览可查看 Case 0415、0577 和 0072 的 CFD 参考点云。各案例的近壁面压力、体积压力和速度 JSON 位于 `public/cfd/case-<ID>/reference/`。加 `?source=mock` 可切换到云端 Mock 联调；GitHub Pages 是哈希路由，参数要写在 `#` 后面（`/#/visualization?case=0415&source=mock`），否则仍走静态数据。
4. 数据组提供论文授权预览图后，将 `CaseCard.vue` 和 `CaseDetailPage.vue` 的装饰性占位区域替换成真实案例图；
5. 当前主导航中的“历史记录（待接入）”为不可点击提示，等历史组完成 `/history` 再改为实际路由。
6. 三维预览页支持「截图 PNG」与「数据 JSON」导出，数据来源（云端 Mock / 本地静态 JSON）会显示在画布右上角。

---

## 质量说明

- 所有标为“参考论文”的指标都来自 PRD V1.0，不是团队计算结果。
- 当前 0–10 演示滑块的数值**不是**任何流体工况参数，且它们来自单独标记的 UI-only schema；它们只用于联调校验、重置及加载动画。
- 成功弹窗只确认前端表单和加载交互，不表示任务已创建或仿真成功。
- 案例卡片、对比表和演示表单支持窄屏布局。
