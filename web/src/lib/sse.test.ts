import { describe, expect, it, vi } from "vitest";
import { eventReader, type ServerEvent } from "./sse";

const stream = (nl: string) =>
    [
        "retry: 2000",
        "",
        "id: 1",
        "event: stage",
        'data: {"stage":"extract","fraction":0.5}',
        "",
        ": keepalive",
        "",
        "id: 2",
        "event: result",
        "data: line one",
        "data:line two",
        "",
        "",
    ].join(nl);

const WANT: ServerEvent[] = [
    { id: 1, event: "stage", data: '{"stage":"extract","fraction":0.5}' },
    { id: 2, event: "result", data: "line one\nline two" },
];

describe("eventReader", () => {
    it.each(["\n", "\r\n"])("reads the same events however the text is cut (%j)", (nl) => {
        const text = stream(nl);
        for (let size = 1; size <= text.length; size++) {
            const read = eventReader();
            const got: ServerEvent[] = [];
            for (let i = 0; i < text.length; i += size) got.push(...read(text.slice(i, i + size)));
            expect(got, `cut every ${size}`).toEqual(WANT);
        }
    });

    it("searches the text that has just arrived, not everything held", () => {
        // A 4 MB event in 16 KB reads. Searching the whole of what is held on
        // each read reads half a gigabyte.
        const chunk = "x".repeat(16 * 1024);
        const read = eventReader();
        read("id: 1\nevent: result\ndata: ");
        let searched = 0;
        const { exec } = RegExp.prototype;
        vi.spyOn(RegExp.prototype, "exec").mockImplementation(function (this: RegExp, s: string) {
            searched += s.length;
            return exec.call(this, s);
        });
        for (let i = 0; i < 256; i++) expect(read(chunk)).toEqual([]);
        vi.restoreAllMocks();
        expect(searched).toBeLessThan(2 * 256 * chunk.length);
        expect(read("\n\n")[0]!.data).toHaveLength(256 * chunk.length);
    });
});
