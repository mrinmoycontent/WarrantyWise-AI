/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import dotenv from "dotenv";
import { createServerApp } from "./server/app.ts";

dotenv.config({ path: [".env.local", ".env"] });

const app = createServerApp();
const PORT = Number(process.env.PORT) || 3000;

app.listen(PORT, "0.0.0.0", () => {
  console.log(`WarrantyWise AI server listening on port ${PORT}`);
});
