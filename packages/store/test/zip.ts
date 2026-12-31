import { deflateRawSync } from "node:zlib";

// Um .zip de verdade, montado na memória: nome → texto.
export function zip(files: Record<string, string>): Buffer {
  const [parts, index]: [Buffer[], Buffer[]] = [[], []];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const body = deflateRawSync(Buffer.from(text, "latin1"));
    const [local, central] = [Buffer.alloc(30), Buffer.alloc(46)];
    local.write("PK\x03\x04", "latin1"); local.writeUInt16LE(name.length, 26);
    central.write("PK\x01\x02", "latin1"); central.writeUInt16LE(8, 10); central.writeUInt32LE(body.length, 20); central.writeUInt16LE(name.length, 28); central.writeUInt32LE(at, 42);
    parts.push(local, Buffer.from(name), body); index.push(central, Buffer.from(name));
    at += 30 + name.length + body.length;
  }
  const end = Buffer.alloc(22);
  end.write("PK\x05\x06", "latin1"); end.writeUInt16LE(index.length / 2, 10); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, ...index, end]);
}
