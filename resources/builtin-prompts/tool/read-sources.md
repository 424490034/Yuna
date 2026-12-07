---
key: tool.read.sources
title: read 选择器参考（文本/目录/URL 之外的来源）
category: tool
version: 3
description: read 对 SQLite、归档、JSON、可执行文件、视频、SVG 与合并冲突的选择器，以及 write 目标，按需经 help://read/sources 读取
---
`read` selectors (and `write` targets) for sources other than text files, directories and URLs.

- SQLite: file.db tables; :table schema/rows; :table:key by primary key; ?limit=, ?where=, ?q=SELECT.
- Archives: ZIP/JAR/APK/WHL, compressed TAR, RAR/7z/ISO/CAB/DEB/RPM/CPIO/AR/LZH/ARJ/ASAR, compressed streams; member via archive.ext:member/path.
- JSON/JSONL/NDJSON: file.json?q=<jq filter>
  - &raw=true unquoted strings, &compact=true one-line values, &offset=&limit= page array elements or result values.
  - `&` inside the filter → %26.
  - Output is text, not one JSON document; follow its continuation hint for the next page.
- Executables (ELF/PE/Mach-O, extensionless ok): overview + function list.
  - :<func|0xaddr> pseudocode, :<func>:asm, :imports, :exports, :strings, :xrefs:<func|0xaddr>.
  - Line ranges apply after the view (bin:main:10-40).
  - Universal Mach-O: host-arch slice by default, bin:@<arch> picks another (bin:@x86_64:main).
  - Executable views are on-disk metadata and static analysis only; they never execute the binary.
- Video requires ffmpeg/ffprobe: bare preview grid+metadata, :412 frame, :1h5m42s/:90s/:01:23 time.
- SVG/SVGZ default text; :img rasterizes an SVG/SVGZ into an image, :raw original.
  - Raster images (PNG, JPEG) need no selector; :img rejects them.
- Merge conflicts: :conflicts lists one line per unresolved merge block.
- `write` targets:
  - archive.ext:member: ZIP/tar families and .asar writable, others read-only.
  - db.sqlite:table: insert.
  - db.sqlite:table:key: JSON update, empty content deletes.
