import { defineConfig } from 'rolldown';

// Rails（Propshaft）が配信する JS のバンドル設定。出力先は app/assets/builds/。
//
// `[name]-[hash].digested.*` という名前は Propshaft との約束で、`.digested` 付きのファイルには
// 二重にダイジェストを付けずそのまま配信する（動的 import や画像のパスが壊れない）。
const ASSET_PUBLIC_PATH = '/assets/';

// import した画像を出力先へコピーし、配信パス（/assets/<name>-<hash>.digested.<ext>）の文字列にする。
// Rolldown 組み込みの asset は配信パスの接頭辞を指定できないため、小さなプラグインで行う。
const imageUrl = {
  name: 'image-url',
  load: {
    filter: { id: /\.(png|jpg)$/ },
    async handler(id) {
      const referenceId = this.emitFile({
        type: 'asset',
        name: id.split('/').pop(),
        originalFileName: id,
        source: await this.fs.readFile(id),
      });
      const url = JSON.stringify(ASSET_PUBLIC_PATH + this.getFileName(referenceId));
      return { code: `export default ${url};`, moduleType: 'js' };
    },
  },
};

// 遅延チャンクからエントリー（application.js）を import していたらビルドを失敗させる。
// application.js のダイジェストは Propshaft が後から付けるため、JS の中に書かれた
// `./application.js` は本番で 404 になる（開発では動いてしまうので気付きにくい）。
const forbidEntryImport = {
  name: 'forbid-entry-import',
  generateBundle(_options, bundle) {
    for (const output of Object.values(bundle)) {
      if (output.type !== 'chunk') continue;
      for (const imported of [...output.imports, ...output.dynamicImports]) {
        if (bundle[imported]?.isEntry) {
          this.error(`${output.fileName} がエントリー ${imported} を import しています`);
        }
      }
    }
  },
};

export default defineConfig({
  input: { application: 'frontend/application.ts' },
  platform: 'browser',
  // 依存ライブラリの 'use client' はバンドルに影響しないので警告しない
  checks: { moduleLevelDirective: false },
  plugins: [imageUrl, forbidEntryImport],
  output: {
    dir: 'app/assets/builds',
    format: 'esm',
    sourcemap: true,
    entryFileNames: '[name].js',
    chunkFileNames: '[name]-[hash].digested.js',
    assetFileNames: '[name]-[hash].digested[extname]',
    // 既定の base64 は大文字小文字だけが違う名前を作りうるので、macOS でも衝突しない文字に絞る
    hashCharacters: 'base36',
    // 最初に読み込む npm パッケージ（React など）は vendor チャンクに分ける。既定ではエントリーに入り、
    // 遅延チャンクも React を使うと、上の forbidEntryImport が防いでいる参照ができてしまう。
    codeSplitting: {
      groups: [{ name: 'vendor', test: /node_modules/, tags: ['$initial'] }],
    },
  },
});
