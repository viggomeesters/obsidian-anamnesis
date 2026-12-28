// Reads the files in a zip with what the platform has (DecompressionStream).
// Only the files asked for are unpacked: an export can hold hundreds of
// megabytes of raw sensor data nobody needs here.

export interface SourceFile {
	name: string;
	/** Chosen by itself, not from a zip. */
	loose?: boolean;
	text(): Promise<string>;
}

/** No single file in an export needs more; stops a damaged or hostile zip. */
export const MAX_FILE = 200 * 1024 * 1024;

async function inflate(data: Uint8Array<ArrayBuffer>, name: string): Promise<Uint8Array> {
	const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
	const parts: Uint8Array[] = [];
	let size = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		size += value.length;
		if (size > MAX_FILE) {
			await reader.cancel();
			throw new Error(`${name} is too large to read.`);
		}
		parts.push(value);
	}
	const out = new Uint8Array(size);
	let at = 0;
	for (const part of parts) {
		out.set(part, at);
		at += part.length;
	}
	return out;
}

/** The files listed in the zip's directory; a file is unpacked only when its text is asked for. */
export function readZip(buffer: ArrayBuffer): SourceFile[] {
	const view = new DataView(buffer);
	let end = -1;
	for (let i = buffer.byteLength - 22; i >= Math.max(0, buffer.byteLength - 22 - 65535); i--) {
		if (view.getUint32(i, true) === 0x06054b50) {
			end = i;
			break;
		}
	}
	if (end === -1) throw new Error("This is not a zip file, or it is damaged.");
	const count = view.getUint16(end + 10, true);
	let at = view.getUint32(end + 16, true);
	if (count === 0xffff || at === 0xffffffff) throw new Error("This zip uses a format for very large files that is not supported.");
	const files: SourceFile[] = [];
	const damaged = () => new Error("This zip file is damaged.");
	for (let i = 0; i < count; i++) {
		if (at + 46 > buffer.byteLength || view.getUint32(at, true) !== 0x02014b50) throw damaged();
		const flags = view.getUint16(at + 8, true);
		const method = view.getUint16(at + 10, true);
		const packed = view.getUint32(at + 20, true);
		const nameLength = view.getUint16(at + 28, true);
		const header = view.getUint32(at + 42, true);
		const name = new TextDecoder().decode(new Uint8Array(buffer, at + 46, nameLength));
		at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
		if (name.endsWith("/")) continue;
		files.push({
			name,
			async text() {
				if (flags & 1) throw new Error(`${name} is locked with a password.`);
				if (method !== 0 && method !== 8) throw new Error(`${name} is packed in a way that is not supported.`);
				if (header + 30 > buffer.byteLength || view.getUint32(header, true) !== 0x04034b50) throw damaged();
				const start = header + 30 + view.getUint16(header + 26, true) + view.getUint16(header + 28, true);
				if (start + packed > buffer.byteLength) throw damaged();
				const data = new Uint8Array(buffer, start, packed);
				return new TextDecoder().decode(method === 0 ? data : await inflate(data, name));
			},
		});
	}
	return files;
}
