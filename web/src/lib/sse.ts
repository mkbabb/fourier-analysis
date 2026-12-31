/** One Server-Sent Event. */
export interface ServerEvent {
    id: number;
    event: string;
    data: string;
}

const BLANK_LINE = /\r?\n\r?\n/g;
/** The longest blank line, less one: how much of the last read could open one. */
const OVERLAP = 3;

/**
 * Splits a stream's text into its events as it is read. Only the text that has
 * just arrived is searched, and an event's text is joined once, when its blank
 * line comes: a compute's answer is a single event of up to megabytes in
 * hundreds of reads, and splitting everything held so far on each of them took
 * the page longer than the drawing did.
 */
export function eventReader(): (text: string) => ServerEvent[] {
    let held: string[] = [];
    let tail = "";
    return (text) => {
        const events: ServerEvent[] = [];
        const seen = tail + text;
        let from = 0;
        BLANK_LINE.lastIndex = 0;
        for (let end = BLANK_LINE.exec(seen); end; end = BLANK_LINE.exec(seen)) {
            const event = parseEvent(held.join("") + seen.slice(from, end.index));
            if (event) events.push(event);
            held = [];
            from = BLANK_LINE.lastIndex;
        }
        const rest = seen.slice(from);
        const keep = Math.min(OVERLAP, rest.length);
        held.push(rest.slice(0, rest.length - keep));
        tail = rest.slice(rest.length - keep);
        return events;
    };
}

function parseEvent(block: string): ServerEvent | null {
    let id = NaN;
    let event = "message";
    const data: string[] = [];
    for (const line of block.split(/\r?\n/)) {
        if (!line || line.startsWith(":")) continue;
        const i = line.indexOf(":");
        const field = i < 0 ? line : line.slice(0, i);
        const value = i < 0 ? "" : line.slice(i + 1).replace(/^ /, "");
        if (field === "id") id = Number(value);
        else if (field === "event") event = value;
        else if (field === "data") data.push(value);
    }
    return data.length || event !== "message" ? { id, event, data: data.join("\n") } : null;
}
