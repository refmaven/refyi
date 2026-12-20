(function exposeMarkdown(root, factory) {
  const markdown = factory();
  if (typeof module !== "undefined" && module.exports) {
    module.exports = markdown;
  } else {
    root.siteMarkdown = markdown;
  }
}(globalThis, () => {
  function isSafeLink(url) {
    const value = url.trim();
    return !/[\u0000-\u001f]/.test(value)
      && !value.startsWith("//")
      && (!/^[a-z][a-z\d+.-]*:/i.test(value)
        || /^(https?:|mailto:)/i.test(value));
  }

  function isSafeImage(url) {
    const value = url.trim();
    return /^https:\/\//i.test(value)
      || (value.startsWith("/images/")
        && !value.split("/").includes("..")
        && !value.includes("\\"));
  }

  function parseInline(text) {
    const nodes = [];
    const pattern = /(!?)\[([^\]]*)\]\((\S+?)(?:\s+"([^"]*)")?\)|(`+)(.+?)\5|(\*\*|__)(.+?)\7|(~~)(.+?)\9|(\*|_)(.+?)\11/g;
    let lastIndex = 0;
    let match;

    while ((match = pattern.exec(text))) {
      if (match.index > lastIndex) {
        nodes.push({ type: "text", value: text.slice(lastIndex, match.index) });
      }

      if (match[2] !== undefined) {
        const node = {
          type: match[1] ? "image" : "link",
          label: match[2],
          url: match[3],
          title: match[4],
        };
        nodes.push(node);
      } else if (match[5]) {
        nodes.push({ type: "code", value: match[6] });
      } else if (match[7]) {
        nodes.push({ type: "strong", children: parseInline(match[8]) });
      } else if (match[9]) {
        nodes.push({ type: "del", children: parseInline(match[10]) });
      } else {
        nodes.push({ type: "em", children: parseInline(match[12]) });
      }

      lastIndex = pattern.lastIndex;
    }

    if (lastIndex < text.length) {
      nodes.push({ type: "text", value: text.slice(lastIndex) });
    }
    return nodes;
  }

  function startsBlock(lines, index) {
    return /^(?: {0,3}(?:#{1,6}\s|```)| {0,3}>| {0,3}(?:[-+*]|\d+[.)])\s+)/.test(lines[index]);
  }

  function parseBlocks(markdown) {
    const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
    const blocks = [];
    let index = 0;

    while (index < lines.length) {
      const line = lines[index];
      if (!line.trim()) {
        index += 1;
        continue;
      }

      const fence = line.match(/^ {0,3}```(?:[^`]*)$/);
      if (fence) {
        index += 1;
        const code = [];
        while (index < lines.length && !/^ {0,3}```\s*$/.test(lines[index])) {
          code.push(lines[index]);
          index += 1;
        }
        if (index < lines.length) index += 1;
        blocks.push({ type: "codeBlock", value: code.join("\n") });
        continue;
      }

      const heading = line.match(/^ {0,3}(#{1,6})\s+(.+?)\s*#*\s*$/);
      if (heading) {
        blocks.push({
          type: "heading",
          level: heading[1].length,
          children: parseInline(heading[2]),
        });
        index += 1;
        continue;
      }

      if (/^ {0,3}>/.test(line)) {
        const quote = [];
        while (index < lines.length && /^ {0,3}>/.test(lines[index])) {
          quote.push(lines[index].replace(/^ {0,3}> ?/, ""));
          index += 1;
        }
        blocks.push({ type: "blockquote", children: parseBlocks(quote.join("\n")) });
        continue;
      }

      const listStart = line.match(/^ {0,3}([-+*]|\d+[.)])\s+(.+)$/);
      if (listStart) {
        const ordered = /^\d/.test(listStart[1]);
        const items = [];
        while (index < lines.length) {
          const item = lines[index].match(/^ {0,3}([-+*]|\d+[.)])\s+(.+)$/);
          if (!item || /^\d/.test(item[1]) !== ordered) break;
          items.push(parseInline(item[2]));
          index += 1;
        }
        blocks.push({ type: "list", ordered, items });
        continue;
      }

      const paragraph = [line.trim()];
      index += 1;
      while (index < lines.length && lines[index].trim() && !startsBlock(lines, index)) {
        paragraph.push(lines[index].trim());
        index += 1;
      }
      blocks.push({ type: "paragraph", children: parseInline(paragraph.join("\n")) });
    }

    return blocks;
  }

  function appendInline(parent, nodes) {
    for (const node of nodes) {
      if (node.type === "text") {
        parent.append(document.createTextNode(node.value));
      } else if (node.type === "code") {
        const code = document.createElement("code");
        code.textContent = node.value;
        parent.append(code);
      } else if (node.type === "link" || node.type === "image") {
        const safe = node.type === "link" ? isSafeLink(node.url) : isSafeImage(node.url);
        if (!safe) {
          parent.append(document.createTextNode(node.type === "image" ? `![${node.label}](${node.url})` : `[${node.label}](${node.url})`));
          continue;
        }

        const element = document.createElement(node.type === "link" ? "a" : "img");
        if (node.type === "link") {
          element.href = node.url;
          if (node.title) element.title = node.title;
          appendInline(element, parseInline(node.label));
        } else {
          element.src = node.url;
          element.alt = node.label;
          if (node.title) element.title = node.title;
          element.loading = "lazy";
        }
        parent.append(element);
      } else {
        const element = document.createElement(node.type);
        appendInline(element, node.children);
        parent.append(element);
      }
    }
  }

  function appendBlocks(parent, blocks) {
    for (const block of blocks) {
      let element;
      if (block.type === "heading") {
        element = document.createElement(`h${block.level}`);
        appendInline(element, block.children);
      } else if (block.type === "paragraph") {
        element = document.createElement("p");
        appendInline(element, block.children);
      } else if (block.type === "blockquote") {
        element = document.createElement("blockquote");
        appendBlocks(element, block.children);
      } else if (block.type === "codeBlock") {
        element = document.createElement("pre");
        const code = document.createElement("code");
        code.textContent = block.value;
        element.append(code);
      } else {
        element = document.createElement(block.ordered ? "ol" : "ul");
        for (const item of block.items) {
          const listItem = document.createElement("li");
          appendInline(listItem, item);
          element.append(listItem);
        }
      }
      parent.append(element);
    }
  }

  function escapeHtml(value) {
    return String(value)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");
  }

  function inlineHtml(nodes) {
    return nodes.map((node) => {
      if (node.type === "text") return escapeHtml(node.value).replaceAll("\n", "<br>\n");
      if (node.type === "code") return `<code>${escapeHtml(node.value)}</code>`;
      if (node.type === "link" || node.type === "image") {
        const safe = node.type === "link" ? isSafeLink(node.url) : isSafeImage(node.url);
        if (!safe) return escapeHtml(node.type === "image" ? `![${node.label}](${node.url})` : `[${node.label}](${node.url})`);
        const title = node.title ? ` title="${escapeHtml(node.title)}"` : "";
        return node.type === "link"
          ? `<a href="${escapeHtml(node.url)}"${title}>${inlineHtml(parseInline(node.label))}</a>`
          : `<img src="${escapeHtml(node.url)}" alt="${escapeHtml(node.label)}"${title} loading="lazy">`;
      }
      const tag = node.type === "strong" ? "strong" : node.type;
      return `<${tag}>${inlineHtml(node.children)}</${tag}>`;
    }).join("");
  }

  function blocksHtml(blocks) {
    return blocks.map((block) => {
      if (block.type === "heading") return `<h${block.level}>${inlineHtml(block.children)}</h${block.level}>`;
      if (block.type === "paragraph") return `<p>${inlineHtml(block.children)}</p>`;
      if (block.type === "blockquote") return `<blockquote>${blocksHtml(block.children)}</blockquote>`;
      if (block.type === "codeBlock") return `<pre><code>${escapeHtml(block.value)}</code></pre>`;
      const tag = block.ordered ? "ol" : "ul";
      return `<${tag}>${block.items.map((item) => `<li>${inlineHtml(item)}</li>`).join("")}</${tag}>`;
    }).join("\n");
  }

  return {
    render(container, markdown) {
      appendBlocks(container, parseBlocks(markdown));
    },
    toHtml(markdown) {
      return blocksHtml(parseBlocks(markdown));
    },
  };
}));
