// Real data written by the first version, before any of the merge, header and
// capture rules changed: the stores of two devices, each with a change that never
// reached the repository, two captures sealed on B, and the file between them. Only the
// username in it was changed since, and what holds it sealed again.
import { afterEach, describe, expect, it, vi } from "vitest";
import * as C from "../src/core/crypto";
import { Engine } from "../src/core/engine";
import { FakeGitHub, FAST, MASTER, MemoryStore } from "./helpers";

const OLD = {
  recoveryCode: "EED9-WXEH-VEXP-9B33-MYZQ-C7VA-XBC1-AADT",
  setupCode: "CTRL1.WyJtZS9jdHJsLXZhdWx0IiwiZ2l0aHViX3BhdF9maXh0dXJlIiwiSjVVdmxuTDlGenpmeDljNjZabFMrMWpROXR2SmFDZ3pROWw5TXBTdjQ5ND0iXQ",
  ids: {
    github: "a5ce08d4-7e19-4671-a7b0-9217be5e9269",
    key: "d4f4e368-20aa-4819-999c-2ea21de66086",
    service: "356be2bc-cd95-41b6-a74b-ff18cc348abf",
    note: "72e97460-4b40-4fb8-aca4-cbeb4a662d34",
  },
  file: {
    sha: "sha2",
    content: "eyJhcHAiOiJjdHJsIiwidiI6MSwiaGVhZGVyIjoie1widlwiOjEsXCJ2YXVsdElkXCI6XCI1Zjk1NDM3ZS1iOGEzLTQxZTQtYjIzOS0yYmZmYmQwYmYzZDBcIixcImtkZlwiOntcImFsZ1wiOlwiYXJnb24yaWRcIixcIm1cIjo2NCxcInRcIjoxLFwicFwiOjEsXCJzYWx0XCI6XCI1UUFpemZzQWQwWm5GUEpNaG5zbVJBPT1cIn0sXCJwYXNzd29yZFwiOntcIml2XCI6XCIwdkN0Z0NlSlZlejZ2TGM0XCIsXCJjdFwiOlwiYUE3MHBRMXJNc3c3VVNWTXRjZ29iaGJRelY4SDIvRVhyWnZIRjVEanpxb08rZFl0cm50Unh0REdkV1BkS0xyS1wifSxcInJlY292ZXJ5XCI6e1wiaXZcIjpcIlBsR3lKT2NmaHlOTlVUMElcIixcImN0XCI6XCJPK1dzbktpODk2ZmU3eVhaT2M2UnVJQ2ZEa0RQMmZka2R0b2taMVJBV1FyVGs0M2E2aWNFZDVISFdsNkdpWDRYXCJ9LFwiaW5ib3hcIjpcIkJEbUdHMzhPVXN6bUNDeVRxRGJDRTloNU9wUmg5eWpBcTBiZVV4cEwzN2FyNUh6YTlMQi91VW43TWhRNm5IRTluNTJuTXBhRlNwVERQKzRGWVR2Y1lYcz1cIixcImF0XCI6MTc5ODMzMTU3NTUwNH0iLCJpdiI6IjhvMHgxZ3d6di82RnFGVlMiLCJjdCI6InA0Ymg4WmpTV2pxTzNiMXdhQVB3Z0pFK1pOdlRnUFRhYWRTNTFaUTFVLzVVOWl3aWJFcGJTc25zenRFNFIrU0g4dGhxQVBZeCszQllONUpDeUZPQjRzeUFKZ29yekJLaFhCVGlmekNqRmQyN1YrSVZITUVrN3ptQ25wQTcvb2NzZGllc0JaOVdKQXlWekhZd1ZCaTJWUENJcCs4RUVkS1ZVcTFZL1pqU0xZQTZ0ZFFyQlVhWUkwbWwra3lEMzhVaHdXWHM3R1ZoRk4zWS84MUdnaEI5Q3drZDVabnQrcmlqQmxBb2pYWk40ZHJFZ3NtbzZaQ0E2RWdFay8xRDJxZUk0Yis4MTVZbmo4bCtTbnFnL1FoYUpXOFJta2Q2bU0wYnlhd3pyYVpheExIQ0xxQ1N4d1dvMWFrTUpRZTZpTWlvMlRwM1pabWhidnlEbUpEWUpoeTdkM0FiazUwaTNkbDRNYUJhcGpvTXZLWlJjM09KWHdENjJPbFRtVFhIWlEvb3JERHF5QnhONFJVR0luUTFEcGwxaGhtcE9DcDViWDM2Qnh1bGZRR0IwczZNV0gzQ3YzRFExeXFHM3Z6eVhCamxHbnZpU0IwcUI0Qk1oY01xTHF1Sk5tdFk3alI4L0NicUpTcGVib3RQZjN2TmhNTGJVS21aMUNCYjRpbEljTy9sY29tdUpGdkpWaGV1S1ZvaEZoUURXNmVJeXMvNVpqcUhGSEcxYWFVSEJzTjlDaFVnM3pQdDYyU2VnRllGNVJWYlpSRWVhVVVpUElxa2Y0dFNFWFZxVi9OWmRwazcrTEVkTUVZOFJIR1lWTTY2aFZnanROZFFiQWp1b3d5ZUQ0czdIajhLTDI1SU1tZzBKWGZmMmxEcFFDcHY0amZ3dWZ1VEJuVXYrU0NxVk1rV0lXZXI0cWo0bVo1UkJkVGxYdHBYbWF3dHZGbGxaTnZBME9mcStWYUlRdFJXcCtwSWprOUhpTVF0cG41b3pGQnk3bkUvNTU5R1BoUCtnSVpHRG5ZODkwRUxrZWVxUHo5bXVadm5pYjhraHp0ZkRwcjlSMjJNNFVaTDRWOHEwZG9Xc2RjeWIvQmhCYVVhWGVacytJZy9ESEllWjI4NGEzelNRMlBCWTFnWUFDUjhLdmxyd3NMSVZ1MlhnQk9ldUkrd3ZPSmZqT0daREdYTTdsNFlMQkh0dE15dGlrOUppSlNEcG9XaVpZNE9wK3VQV0dzb1V1dW84eUpoSlV0aVNYYXdpeERNaDI4bU44YXFFZjdLOEgwYUJ3T0RCT2g5RkZxdmJJRFJXRjV2ZmVJRXhoMGR1R04rS0tBODJOeGZjQ0RvL3Z1T2E5RWdwV0t3WkcyTnZQQ09sQm1GQ1pQSzhnek9uYkkrN0RRSlhXNm1YeGxVd3B6R2xxWU0wWXU3eFZ0NUNGQ2pHbk40WXNHc05aSGxPai82eHhSNEZiQ0VNTG1Lb0pBL0pEZGVZQXgyTzNlNkFqYzVLbFNzZ3V5eGxkdkxZYWJxa3hIdDgwT1J0K1daK1dQbzdRVHRjc0dWOUVmSEVQQ1hQTFhnM0E1eEpNVnhrQVU5S3RNT3Q2aDFWSmplMWZrNHdpRGpUWU4rVkp1NS92T0dYclMwOEtUZ3NvZG9waDE2UU81WnB6ZXM5T3lRazM5dDRqd2VmclRyY1ExbTE2T3pvN0NFWFlEdElmTS9YVzBXSFRpMStSTHU3eDJlVS9EMWlqL00rQU52VDZmNkcySDJDWjdjTEtSa2xPVHdGcU9FNDhDbC9qOHgvcFF1MGR3VWdpWkpZSC8zd1Y0cXdSNHZ4ZXpzR01ubVpnZVhVT00xVEhvdnBTTGN4aDZxSVNGZ3RKREFmMFNTQkg1TUw5M2QxYlVoRHRCamlLTGZVTXVYRkdOTUJHR3lkc00zMUFzMEh3dz0ifQ==",
  },
  a: {
    vault: "{\"app\":\"ctrl\",\"v\":1,\"header\":\"{\\\"v\\\":1,\\\"vaultId\\\":\\\"5f95437e-b8a3-41e4-b239-2bffbd0bf3d0\\\",\\\"kdf\\\":{\\\"alg\\\":\\\"argon2id\\\",\\\"m\\\":64,\\\"t\\\":1,\\\"p\\\":1,\\\"salt\\\":\\\"5QAizfsAd0ZnFPJMhnsmRA==\\\"},\\\"password\\\":{\\\"iv\\\":\\\"0vCtgCeJVez6vLc4\\\",\\\"ct\\\":\\\"aA70pQ1rMsw7USVMtcgobhbQzV8H2/EXrZvHF5DjzqoO+dYtrntRxtDGdWPdKLrK\\\"},\\\"recovery\\\":{\\\"iv\\\":\\\"PlGyJOcfhyNNUT0I\\\",\\\"ct\\\":\\\"O+WsnKi896fe7yXZOc6RuICfDkDP2fdkdtokZ1RAWQrTk43a6icEd5HHWl6GiX4X\\\"},\\\"inbox\\\":\\\"BDmGG38OUszmCCyTqDbCE9h5OpRh9yjAq0beUxpL37ar5Hza9LB/uUn7MhQ6nHE9n52nMpaFSpTDP+4FYTvcYXs=\\\",\\\"at\\\":1798331575504}\",\"iv\":\"OSXAEUJW+RzIP2yK\",\"ct\":\"KaeO451e2GcTJIp18Fk2s8qW6QueUo8HvUba/EfBwOO9+jcDThYqVhqacXniSh8dAhUGvs+U/2C4xm4j6PY0fTEHNwdxJ8IQBn5rsTCBl1NxColquqrUl79vECCIKD/EjewSeIbTIcxdpcCa1qeKU/R4WmohmXGIOnDz1et+mU9XWJ6lOFcMSjwo/0n3iR2/e19Buq1MVit7OB+7e2x6hBZQQU8ZfJPMPVrkCa8TBlipZnlqrprF+YAHLwvHJt/HtNILQr1HXdCTwowrYB76kctLXXmaWNRgvQmuoF4tTgKsR4OwHHoL2XUm/IdH/eGNQZhm5ocYgMAUQ1ggOi92TYjeRaQoltKhS9XujzhCtuRo1ZPUc29LgvQvUCAU71q7nyl0pUopxNDHrTyU3zUnA8OPFyXEoQfsjl4CxZt5VqN6Tcam57E68i2K2bQ1JaVj9PIqc0zOXM/LsIN9gc14WwZijuyDKd4bMREbpKW3sHnPmQ0hppBnsC2dR8zc2rM9Ootk0D5yct0Hb3MT0nLVoymV4UKCon7xyYaMa+KUdOxcKDKMUfjRuBhd3H63ju4pkhiWUuE8AnOseHY5V9ZVNoC8YroiLuA/2NFfYEMSjAy1H6rSWoIvn6kCkT2Gt218ofIGv9vZtF04JAeV/01wYrzg3W6tGkJpjLzKKHZg1AGlu08YYU1aSjC7Q/17icJKU8Ee4sxcTksmBUx5H8O6hNCl5yYVQc5+F/aMgsUVRzU0HXLlN7lOHOSKWqr0Q09UVSqtP7jFqK50Lgny4uq1EanuEL2QLhvv7MWTEHIoqWgJFV88ORjtlJ2ZSRctEL+dGDVS4toMOoFVxvun1A2EYhDlk/rk2fgW8yM5WdyjyxqKKZg+gMYWMZhCtIcWNqSb+ZuUhASiG7IglZmSfuZN2BjU1rOjIRKu4IDoNYPuS3NTxPbyuNenPzphvZjRjqMHrltNsRk025Q6aqV+Vr4iah76d5qpT1QEkPPA5pQjlV0xcGOTqlhsLx8OW77LXEWfZUGDcAEYWrOLVqFg1PHLa4UkHYMGJaPc9q3boY20YG0yesmenAOsiAs7vT2QoXIcRBMth5r0z3aX5398jMROzheCo/4SAJ2F3H9PdBsY6XnK47g5TEF+DoUr2X7Tle+GeKdOSmSCQaQ9AT8kr+rhJkgvE8oKQHkcg2y05DnffAC/HZ3bnaGWMNUpxfTbN/wHLOjZfvhoIhnM+SNGyIC6VEoMZg8WSQRW4Mxebj44YqKq1x3hr+4m+6Lw4c+aQOLjHA/AbRY0ueb+00qzvcNQvhqGeg82WVV3hBTlHnai2nAPa1npL1BknkwKGp/NE5M8Sud8MJB/ts+X4U35MduNluJefu91dyjb+8b/CehXiolRn2DmeB8rtwsbt3i+e+y8cQ5kWavi3lmQ73DYok4lCmpsAFhd1cqeV1BZ\"}",
    rev: "13",
    due: "[\"2031-01-05\",\"2031-02-01\",\"2027-12-01\"]",
    secretKey: "\"J5UvlnL9" + "Fzzfx9c66ZlS+1jQ9tvJaCgzQ9l9MpSv494=\"",
    inboxKey: "\"BDmGG38OUszmCCyTqDbCE9h5OpRh9yjAq0beUxpL37ar5Hza9LB/uUn7MhQ6nHE9n52nMpaFSpTDP+4FYTvcYXs=\"",
    device: "{\"id\":\"cred\",\"salt\":\"salt\",\"box\":{\"iv\":\"T0lmCfMvTNKN6mjg\",\"ct\":\"ADuZY0CotA7L8s8Lo7O25jmFLj0oNrmHZpV4JkkQsSEU+sv52E2uhwRZ3O7IHfCe\"}}",
    dirty: "true",
  },
  b: {
    vault: "{\"app\":\"ctrl\",\"v\":1,\"header\":\"{\\\"v\\\":1,\\\"vaultId\\\":\\\"5f95437e-b8a3-41e4-b239-2bffbd0bf3d0\\\",\\\"kdf\\\":{\\\"alg\\\":\\\"argon2id\\\",\\\"m\\\":64,\\\"t\\\":1,\\\"p\\\":1,\\\"salt\\\":\\\"5QAizfsAd0ZnFPJMhnsmRA==\\\"},\\\"password\\\":{\\\"iv\\\":\\\"0vCtgCeJVez6vLc4\\\",\\\"ct\\\":\\\"aA70pQ1rMsw7USVMtcgobhbQzV8H2/EXrZvHF5DjzqoO+dYtrntRxtDGdWPdKLrK\\\"},\\\"recovery\\\":{\\\"iv\\\":\\\"PlGyJOcfhyNNUT0I\\\",\\\"ct\\\":\\\"O+WsnKi896fe7yXZOc6RuICfDkDP2fdkdtokZ1RAWQrTk43a6icEd5HHWl6GiX4X\\\"},\\\"inbox\\\":\\\"BDmGG38OUszmCCyTqDbCE9h5OpRh9yjAq0beUxpL37ar5Hza9LB/uUn7MhQ6nHE9n52nMpaFSpTDP+4FYTvcYXs=\\\",\\\"at\\\":1798331575504}\",\"iv\":\"Ze+Hdpm05Zh6p6G3\",\"ct\":\"CbpkB/6CKOoC+2xPIbicgk2MWy3VMNHQCtItW6s4M75uJYwIgLELIcFhYl2f46PoGUy27EzF/xbPDmxqiVfAFqBAm0xRK/zl5TMbhIzwC/SraS90sEo1+7uvgKdz2lNzz1VcJidIkEwTjbabjZ4NYNh+89HkNUC24FpJIX4OD2w3q0ygaWh0TEjZfkyhWxCpbipbdtXUmufMt+H+asz55CXy3viHNeF7FeeYpb6VyQgSj7qJvcLn3aoRhW4Yehnenl94X6ZjKDvvYAwAnul2c1Bzyl54uW2Y+6srQqQds1qaNO8sOVhu6kU9KMGMOGeAul96Y1B+/OCggS3TLWh2oofM7d/Qcq84SDdV7uG40fzfiq4yikWTZmKK3xsSmcqZYkc65I6yegHpdYMRMOYPgsUxpViEabcTsaCnbz/MF17z8bHF9kTe7yshejoXzLgXA5XA0x4IiATtiRqzDKBnFKaKSiMrOJnCGUDCogmFCvUO8orR58u3Q0w2/cG1U8qS3HJiyynivbNCHYGFXzJndb30RXwF9WR4Zi+EBNoi1YQ9Kjsh/ooSsejmSr7mO4pGCU+waPtdiNjj1dT7OmbOF0ynHVrNDncEzR9atCAb0utYZ9alTiuWSvmUv41YQtQFWlKnyasF8UxKnRsezatHaeYs2SObLD/H8Eht8RZ/p5cPhXvgs2T9fx5VwRKrc25crpNc/DHpVREkfEx+18c4bxi3oznwQpRB/x3xyCqR3QY1b82fKrWzNil1akpmr4tHMki1pBu8DPlQrqfqMRmBZMO0NUmpjl8PyC/MQqXezit/jE9pSAKA19Z10Q2HH2e675FmbaULa/fdvdcn3Nt03cjCvN0Ni2B1kN0It6pzASKNtXoA308Zulfjika4ipCmFIHwg7SbXP5bJrfkflr7zywnMkLhQHF3362XF6njuG+eolfjA2ysOOCVjhjVFgiI8PmaysAszLhlKBwoopAneKxnpQUBWJyTIIOdTusDtVJZinh85cuOTNbMCCzCOnxIi52XLEK8VB96YA/8lZjtaZKf8oeMV4KNGuuEuCCreJk4ZfDOVSUXR+1n3CAWYDsx5Tlisw+CfAKQ4xbtjFNSVkIEEc/OkgsRCozAUCx2iLwCFMt+vq9H707J4cFKLZDBWQmozo0IcQ7dzcRhnDFB6p4RqxyqaT84JCAXYCHhskgId4RPWyej2Pb2TT2TOXVp5dOkN9GTy2yct40WJDoHFMPlteZC71jozl+eXJ9ATtmbBWmtnRlSYuHqWzKjZgfAC6pjPR4ThPBDWpyd8F1YyieImHw/WIYFUWfEQ53bDPeUufch3GV4Qd6C21gBItCxV41admUpsY+swkUc7kNkYC7/QMXyOBHp2k1mnMov2zmy7zK5STpyHyOd0OBvuX+t4I0odlCn0yPRN/g+UZRydcIZYgo8mk7sLYgpbgpFyA==\"}",
    rev: "3",
    due: "[\"2031-01-05\",\"2031-02-01\",\"2027-12-01\"]",
    secretKey: "\"J5UvlnL9" + "Fzzfx9c66ZlS+1jQ9tvJaCgzQ9l9MpSv494=\"",
    inboxKey: "\"BDmGG38OUszmCCyTqDbCE9h5OpRh9yjAq0beUxpL37ar5Hza9LB/uUn7MhQ6nHE9n52nMpaFSpTDP+4FYTvcYXs=\"",
    dirty: "true",
    inbox: "[\"{\\\"epk\\\":\\\"BDUkgOGOtG1eiUChZLMsKtXl+8ODaLJUAQSmjkr8ziPNk3Gd4cGFkBaXNwlhGbxWBswrwxUIjhyi2Key6isMjyw=\\\",\\\"iv\\\":\\\"a5Um/LSRPhdVhkt6\\\",\\\"ct\\\":\\\"wWAMDUhEzKYn3SsN4qT+IqlXsU6N9628WPmsSVAirXyNHfqD/3XwapoEvlW0CGJ3RyGxpRwmeMOAdfo46l7fI+d38r4ZCHvohacKxv3nFuFPTEU0IMDu0Mxop3ap4cb3gdZOqxuKBqaJ8b/r7+R73Nj2Tf2DHJEieJdY3Co9y/j7bvyzBMIPQyU1Pop7ZpdfMGUCJF3fj/j+\\\"}\",\"{\\\"epk\\\":\\\"BJNoovQECYtEg5K0Dd7YFsX3U5L8712BQijCI+ErYLpKFGgnodfXDkJchwDzLxQ9+iOIIsSuOBHiwHEGZoZYTAA=\\\",\\\"iv\\\":\\\"za5bX85h+r6pcFRl\\\",\\\"ct\\\":\\\"XRsB4r8B44wSPYUB+Dy1FQu10rjFRUtnrIPRk91bW0YO4Hqd+zxQRw+bJQt0g0KIQxyKaNZsJ1cpzrgyp2sZzT0K61hJRP7YkvocTwY6WTuL+FvMw76iXmX7e8r0b3O1wCoJBoUINrzAThFMQWMUaKUBtUddutiY8NIAgfpRVu2rqAkijGS/16/1HPAYxFf4TCQ=\\\"}\"]",
  },
};
const NEW = "bokari-lunefa-tosemi-12";

const open: Engine[] = [];
const load = (data: Record<string, string>) => {
  const store = new MemoryStore();
  for (const [key, value] of Object.entries(data)) store.data.set(key, value);
  const engine = new Engine(store, new MemoryStore(), { kdf: FAST });
  open.push(engine);
  return { store, engine };
};
const setup = () => {
  const hub = new FakeGitHub();
  hub.token = "github_pat_fixture";
  hub.file = { ...OLD.file };
  vi.stubGlobal("fetch", hub.fetch);
  return { hub, a: load(OLD.a), b: load(OLD.b) };
};
// Every test uses the token inside the old data, so no sync may outlive its test.
afterEach(async () => {
  for (const engine of open.splice(0)) {
    await engine.syncNow();
    await engine.lock();
  }
  vi.unstubAllGlobals();
});

describe("data written by the first version", () => {
  it("opens with the password, the device and the recovery code", async () => {
    const { a, b } = setup();
    await a.engine.unlock(MASTER);
    expect((await a.engine.item(OLD.ids.github)).secret).toBe("Second-Pass-22");
    await a.engine.lock();
    await a.engine.unlockWithDevice(btoa("x".repeat(32)));
    expect((await a.engine.item(OLD.ids.note)).notes).toBe("switch on top, router below");
    await b.engine.recover(OLD.recoveryCode, NEW);
    await b.engine.lock();
    await b.engine.unlock(NEW);
  });

  it("syncs, with sealed captures and changes both devices still had", async () => {
    const { hub, a, b } = setup();
    expect((await b.engine.snapshot()).waiting).toBe(2);
    await a.engine.unlock(MASTER);
    await b.engine.unlock(MASTER);
    for (const d of [a, b, a, b]) await d.engine.syncNow();
    const writes = hub.writes;
    for (const d of [a, b]) {
      await d.engine.syncNow();
      const items = (await d.engine.snapshot()).items;
      expect(items).toHaveLength(6);
      const github = await d.engine.item(OLD.ids.github);
      expect(github).toMatchObject({ secret: "Second-Pass-22", totp: "JBSWY3DPEHPK3PXP", notes: "backup codes 11 22" });
      expect(github.history!.map((h) => [h.secret, h.from]).sort()).toEqual([
        ["From-Import-33", "Chrome import"],
        ["Third-Pass-55", "Noticed while locked"], // that version did not note the old one with it
        ["Xy7!kLm2@pQr9", undefined],
      ]);
      expect((await d.engine.item(OLD.ids.key)).tags).toEqual(["ci", "deploy"]);
      expect((await d.engine.item(OLD.ids.service)).favorite).toBe(true);
      expect((await d.engine.item(OLD.ids.note)).notes).toBe("switch on top, router below");
      expect(items.find((i) => i.url === "https://sealed.ro/login")).toMatchObject({ username: "me", hasSecret: true });
      expect((await d.engine.snapshot()).found).toMatchObject([{ origin: "https://found.ro", username: "me" }]);
      expect((await d.engine.plan({ type: "login", url: "https://never.ro/", secret: "x", at: 1 } as never)).action).toBe("none");
    }
    expect(hub.writes).toBe(writes);
  });

  it("takes what this version notes on an entry, and keeps what the old one had", async () => {
    const { a, b } = setup();
    await a.engine.unlock(MASTER);
    const { edited: _, ...github } = await a.engine.item(OLD.ids.github);
    await a.engine.save({ ...github, noAgents: true, madeAfter: "2026-01-31" }, OLD.ids.github);
    await b.engine.unlock(MASTER);
    for (const d of [a, b, a, b]) await d.engine.syncNow();
    for (const d of [a, b]) {
      const { items } = await d.engine.snapshot();
      expect(items.filter((i) => i.noAgents).map((i) => i.id)).toEqual([OLD.ids.github]);
      const github = await d.engine.item(OLD.ids.github);
      expect(github).toMatchObject({ noAgents: true, secret: "Second-Pass-22", notes: "backup codes 11 22" });
      expect(github.history!.map((h) => h.secret)).toContain("Third-Pass-55");
      expect((await d.engine.item(OLD.ids.service)).favorite).toBe(true);
    }
  });

  it("joins with an old setup code", async () => {
    setup();
    const c = load({});
    await c.engine.join(OLD.setupCode, MASTER);
    expect((await c.engine.snapshot()).items).toHaveLength(5);
  });

  it("keeps a new password and a new recovery code made apart on old headers", async () => {
    const { a, b } = setup();
    await a.engine.unlock(MASTER);
    await b.engine.unlock(MASTER);
    const { recoveryCode } = await a.engine.newRecoveryCode({ password: MASTER });
    await b.engine.changePassword({ password: MASTER }, NEW);
    for (const d of [a, b, a]) await d.engine.syncNow();
    for (const d of [a, b]) {
      await d.engine.lock();
      await expect(d.engine.unlock(MASTER)).rejects.toThrow(C.WrongKeyError);
      await d.engine.unlock(NEW);
      await d.engine.lock();
      await expect(d.engine.recover(OLD.recoveryCode, MASTER)).rejects.toThrow(C.WrongKeyError);
    }
    await b.engine.recover(recoveryCode, MASTER);
  });
});
