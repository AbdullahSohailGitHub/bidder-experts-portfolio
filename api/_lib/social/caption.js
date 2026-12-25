// LinkedIn "little text" format: characters with a special meaning are escaped. #word stays a hashtag.
export function linkedinCommentary(text) {
  let out = "";
  const chars = Array.from(String(text || ""));
  let inTag = false;
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const word = /[\p{L}\p{N}_]/u.test(ch);
    if (inTag && !word) inTag = false;
    if (ch === "#") {
      const next = chars[i + 1] || "";
      if (/[\p{L}\p{N}_]/u.test(next) && !inTag) { out += "#"; inTag = true; } else out += "\\#";
    } else if (inTag && ch === "_") {
      out += ch;
    } else if ("|{}@[]()<>*_~\\".includes(ch)) {
      out += "\\" + ch;
    } else out += ch;
  }
  return out;
}
