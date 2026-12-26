import { importOfficialDataset, openDatabase } from "@twiggy/database";

const db = openDatabase();
const result = importOfficialDataset(db);
console.log("Dataset import complete:", JSON.stringify(result, null, 2));
db.close();
