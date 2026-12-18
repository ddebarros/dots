/**
 * Find and delete old example MicroVMs.
 *
 *   npx tsx examples/microvm/09-cleanup.ts                    # dry run: only lists
 *   DELETE=1 npx tsx examples/microvm/09-cleanup.ts           # deletes what it lists
 *   MAX_AGE_HOURS=24 npx tsx examples/microvm/09-cleanup.ts   # age limit (default 1)
 *
 * Needs DIGITALOCEAN_ACCESS_TOKEN (and DIGITALOCEAN_API_URL for a non-default
 * API address). You should see each tagged MicroVM older than the limit with
 * its state and age, then a count. The list covers every MicroVM with the tag,
 * including ones made by other tools, so read the dry run before DELETE=1.
 * Downstream code imports from "@digitalocean/dots/microvm".
 */
import { MicroVM } from "../../src/dots/microvm/index.js";

// 1. Read the settings. Only DELETE=1 deletes anything.
const maxAgeHours = Number(process.env.MAX_AGE_HOURS ?? "1");
if (!Number.isFinite(maxAgeHours) || maxAgeHours < 0) {
    throw new Error("MAX_AGE_HOURS must be a number of hours");
}
const reallyDelete = process.env.DELETE === "1";
const cutoff = Date.now() - maxAgeHours * 3_600_000;
const tag = process.env.CLEANUP_TAG ?? "dots-microvm-example";

// 2. Walk every tagged MicroVM. The paginator fetches pages as you iterate.
//    Skip the ones newer than the limit and print the rest.
let old = 0;
let deleted = 0;
for await (const vm of MicroVM.list({ tag, perPage: 100 })) {
    const created = vm.info.createdAt;
    const createdMs =
        created instanceof Date
            ? created.getTime()
            : created === undefined || created === null
            ? Number.NaN
            : Date.parse(String(created));
    if (!Number.isFinite(createdMs) || createdMs > cutoff) continue;

    old++;
    const ageHours = ((Date.now() - createdMs) / 3_600_000).toFixed(1);
    console.log(`${vm.id}  ${vm.state}  ${ageHours} h old`);

    // 3. Delete it only when DELETE=1.
    if (reallyDelete) {
        await vm.delete();
        deleted++;
    }
}

// 4. Summary.
console.log(`4. ${old} tagged MicroVMs older than ${maxAgeHours} h`);
console.log(
    reallyDelete
        ? `   deleted ${deleted}`
        : "   dry run: nothing deleted. Set DELETE=1 to delete them.",
);
