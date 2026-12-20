import { serveComponent } from "../../../../../components/_shared/worker-shim.mjs";

// 常に例外を投げ、shim に failed を返させる試験用部品
serveComponent({
  detect: () => {
    throw new Error("intentional failure");
  }
});
