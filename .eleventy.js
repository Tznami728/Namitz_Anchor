const fs = require("fs");
const path = require("path");
const { default: Image, generateHTML } = require("@11ty/eleventy-img");
const { addVideoContainerClass } = require("./src/utils/addVideoContainerClass");
const markdownIt = require("markdown-it");
const markdownItFootnote = require("markdown-it-footnote");
const { normalizeTags, makeTagSlug } = require("./src/utils/tagUtils");
const { feedPlugin } = require("@11ty/eleventy-plugin-rss");

function extractPostTags(post) {
  const tagsFromData = [
    ...normalizeTags(post.data?.hashtags),
    ...normalizeTags(post.data?.tags),
  ];

  let body = "";

  if (post.inputPath) {
    try {
      const sourcePath = path.join(__dirname, post.inputPath);
      const source = fs.readFileSync(sourcePath, "utf8");
      const frontMatterMatch = source.match(/^---\s*[\s\S]*?---\s*/);
      body = frontMatterMatch ? source.slice(frontMatterMatch[0].length) : source;
    } catch (error) {
      body = "";
    }
  }

  const bodyTags = Array.from(body.matchAll(/(^|[\s(])#([^\s#<>()]+)/g), (match) => match[2].trim());
  const allTags = [...tagsFromData, ...bodyTags].map((tag) => tag.trim()).filter(Boolean);

  return [...new Set(allTags)];
}

module.exports = function (eleventyConfig) {
eleventyConfig.addPassthroughCopy("src/styles.css");
eleventyConfig.addPassthroughCopy("src/utils");
eleventyConfig.addPassthroughCopy("src/signs");
eleventyConfig.addPassthroughCopy("src/gallery");
eleventyConfig.addPassthroughCopy("src/photos");
eleventyConfig.addPassthroughCopy("src/images");

// 文章發表時間的 filter
eleventyConfig.addFilter("readableDate", (dateObj, inputPath) => {
  let d;

  // 如果有指定 date，優先使用指定的 date
  if (dateObj) {
    if (dateObj instanceof Date) {
      d = dateObj;
    } else if (typeof dateObj === "string" || typeof dateObj === "number") {
      const parsed = new Date(dateObj);
      if (!Number.isNaN(parsed.getTime())) {
        d = parsed;
      }
    }
  }

  if (!d && inputPath) {
    // 否則讀取文件的最後修改時間
    try {
      const filePath = path.join(__dirname, inputPath);
      const stats = fs.statSync(filePath);
      d = new Date(stats.mtime);
    } catch (error) {
      // 如果無法讀取文件，使用當前日期
      d = new Date();
    }
  }

  if (!d) {
    // 如果既沒有 dateObj 也沒有 inputPath，使用當前日期
    d = new Date();
  }

  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}/${day}`;
});

// 計算閱讀時間的 filter
eleventyConfig.addFilter("readingTime", (content) => {
  // 移除 HTML tag
  const text = content.replace(/<[^>]*>/g, "").trim();

  // 移除空白與換行，只算實際字元
  const charCount = text.replace(/\s+/g, "").length;

  // 以每分鐘 250 字估算
  const minutes = Math.max(1, Math.ceil(charCount / 250));

  return minutes;
});

// 計算字元數的 filter
eleventyConfig.addFilter("charCount", (content) => {
  // 移除 HTML tag
  const text = content.replace(/<[^>]*>/g, "").trim();

  // 計算字元數（包含空白）
  return text.length;
});

// 擷取文章第一個段落
eleventyConfig.addFilter("firstParagraph", (content) => {
  if (!content) {
    return "";
  }

  const match = String(content).match(/<p\b[^>]*>([\s\S]*?)<\/p>/i);
  return match
    ? match[1].split(/(?: {2,}|<br\s*\/?>)/i, 1)[0].replace(/\s+/g, " ").trim()
    : "";
});

// 自訂 strftime filter，支援 %Y, %m, %d, %m-%d 格式
eleventyConfig.addFilter("strftime", (date, format) => {
  if (!(date instanceof Date)) {
    return "";
  }
  
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  
  // 根據 format 返回對應的值
  if (format === "%Y") return year.toString();
  if (format === "%m") return month;
  if (format === "%d") return day;
  if (format === "%m-%d") return `${month}/${day}`;
  
  // 默認返回 YYYY-MM-DD
  return `${year}-${month}/${day}`;
});

// 自訂 filter：將 hashtag 內容轉成可點擊連結
eleventyConfig.addFilter("hashtagLinks", (content) => {
  if (!content) {
    return "";
  }

  return String(content).replace(/(^|[\s(])#([^\s#<>()]+)/g, (match, prefix, tag) => {
    const slug = makeTagSlug(tag);
    return `${prefix}<a href="/tags/${slug}/" class="hashtag">#${tag}</a>`;
  });
});

// 自訂 filter：把 tag 字串轉為 slug
eleventyConfig.addFilter("makeTagSlug", (tag) => makeTagSlug(tag));

// 文章 collection，按日期倒序排列
eleventyConfig.addCollection("posts", function (collectionApi) {
  return collectionApi
  .getFilteredByGlob("src/posts/*.md")
  .sort((a, b) => b.date - a.date);
});

eleventyConfig.addCollection("tagList", function (collectionApi) {
  const posts = collectionApi.getFilteredByGlob("src/posts/*.md"); // 列出所有文章
  const map = new Map(); // 用 Map 來儲存 tag 與對應的文章

  posts.forEach((post) => { // 遍歷每篇文章
    const tags = extractPostTags(post); // 取得文章的所有 tag

    tags.forEach((tag) => {
      const slug = makeTagSlug(tag); // 將 tag 轉為 slug
      if (!map.has(slug)) { // 如果 Map 中還沒有這個 slug，則新增一個 entry
        map.set(slug, { slug, label: tag, posts: [] });
      }

      map.get(slug).posts.push(post); // 將文章加入對應的 tag entry 中
    });
  });

  return Array.from(map.values()).sort((a, b) => a.label.localeCompare(b.label, "zh-Hant")); // 將 tag 按 label 排序，使用 zh-Hant locale 以符合中文排序規則
});

// works collection，按日期倒序排列
eleventyConfig.addCollection("works", function (collectionApi) {
  return collectionApi
  .getFilteredByGlob("./src/works/*.md")
  .sort((a, b) => b.date - a.date);
});

// links collection，從 links.txt 解析成清單
eleventyConfig.addCollection("links", function () {
  const linksFile = path.join(__dirname, "src/utils/links.txt");

  if (!fs.existsSync(linksFile)) {
    return [];
  }

  const content = fs.readFileSync(linksFile, "utf8");
  const rawBlocks = content
    .split(/\r?\n\s*\r?\n/)
    .map((block) => block.trim())
    .filter(Boolean);

  return rawBlocks.map((block, index) => {
    const lines = block
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);

    let title = "";
    let url = "";
    const descriptionLines = [];

    lines.forEach((line) => {
      if (!title) {
        title = line;
        return;
      }

      if (!url && /^https?:\/\//i.test(line)) {
        url = line;
        return;
      }

      descriptionLines.push(line);
    });

    return {
      title,
      url,
      description: descriptionLines.join(" "),
      key: `${index}-${title}`,
    };
  }).filter((item) => item.title && item.url);
});

// photos collection，自動掃描 photos 目錄中的所有圖片
eleventyConfig.addCollection("photos", function () {
  const photosDir = path.join(__dirname, "src/photos");
  const photos = fs.readdirSync(photosDir)
    .filter(file => /\.(webp|jpg|jpeg|png|gif)$/i.test(file))
    .sort((a, b) => b.localeCompare(a)); // 倒序排列
  
  return photos.map(file => ({
    name: file,
    path: `photos/${file}`,
    nameWithoutExt: path.basename(file, path.extname(file))
  }));
});
//photos collection，自動掃描 photos 目錄中的所有圖片
//按檔案名稱倒序排列（最新的圖片在前）
//添加 photos 的 passthrough copy，確保圖片被複製到輸出目錄

// 對 Markdown 內容中的 YouTube iframe 自動加上樣式 class
eleventyConfig.addTransform("addVideoContainerClass", (content, outputPath) => {
  if (outputPath && outputPath.endsWith(".html")) {
    return addVideoContainerClass(content);
  }

  return content;
});

// 圖片處理 Shortcode
eleventyConfig.addNunjucksAsyncShortcode("responsiveImage", async (src, alt, sizes = "100vw", thumbnailOnly = false) => {
  const imagePath = path.join(__dirname, "src", src);
  
  try {
    const metadata = await Image(imagePath, {
      widths: [300, 1000],
      formats: ["webp"],
      outputDir: "./_site/img/",
      urlPath: "/img/",
      filenameFormat: function (id, src, width, format, options) {
        let outputFilename = `${path.basename(src, path.extname(src))}-${width}w.${format}`;
        return outputFilename;
      }
    });

    const imageAttributes = {
      alt,
      sizes,
      loading: "lazy",
      decoding: "async",
    };

    const outputMetadata = thumbnailOnly
      ? { webp: metadata.webp.slice(0, 1) }
      : metadata;

    return generateHTML(outputMetadata, imageAttributes);
  } catch (error) {
    console.error(`Error processing image: ${src}`, error.message);
    // 如果圖片處理失敗，返回原始圖片
    return `<img src="/photos/${path.basename(src)}" alt="${alt}" loading="lazy" decoding="async">`;
  }
});


// Markdown-it 設定，啟用 HTML 與腳註功能
eleventyConfig.setLibrary("md", markdownIt({ html: true }).use(markdownItFootnote));

// RSS feed plugin configuration
eleventyConfig.addPlugin(feedPlugin, {
  type: "atom",
  outputPath: "/feed.xml",
  collection: {
    name: "posts",
      // 增加上限以包含更多文章；若要不限制可改為一個很大的數字或移除此欄
      limit: 1000,
  },
  metadata: {
    language: "zh-Hant",
    title: "Namitz's Anchor",
    subtitle: "一些雜言雜語",
    base: "https://namitz.com/",
    author: {
      name: "奈米子 Namitz",
      email: "namitzmusic@gmail.com",
    }
  }
});

  return {
    dir: {
      input: "src",
      output: "_site"
    }
  };
};