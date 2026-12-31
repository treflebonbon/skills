# Marp Design Template

既存のテンプレートは `dracula` theme を指定する。これは Marp Core の組み込み theme ではないため、対象プロジェクトに登録済みの CSS がある場合だけ使う。見つからない場合は組み込みの `default` を選び、その他の構成はこのテンプレートに従う。

## Structure

Separate slides with `---`. `dracula` needs a theme CSS registered in the target project; without it use `default` and say so.

```markdown
---
marp: true
theme: dracula
paginate: true
---

# Presentation Title

Subtitle or author name

---

## Agenda

- Topic 1

---

## Slide Title

- Key point 1

---

## Summary

- Takeaway 1
```

## Styling Options

```markdown
<!-- _class: lead -->  # Center content
<!-- _class: invert --> # Dark background
<!-- _backgroundColor: #fff -->
<!-- _color: #333 -->
```

## Images

```markdown
![width:500px](image.png)
![bg right](background.png)
```
