# Markdown Viewer Feature Sample

Open this file in **Markdown Viewer** to try its live preview, themes, resizable panes,
code highlighting, and copy controls.

## Text and inline formatting

Markdown supports **bold text**, *italic text*, ***both together***, ~~strikethrough~~,
`inline code`, and [links](https://www.markdownguide.org/basic-syntax/ "Markdown syntax guide").
Autolinks such as https://example.com are recognized too.

You can also write a line break with two trailing spaces.  
This is the next line in the same paragraph.

Escaped punctuation stays literal: \*not italic\*, \# not a heading, and `& < >`.

## Headings

The document title above is level 1. Here are levels 2 through 6:

### Level 3

#### Level 4

##### Level 5

###### Level 6

## Lists

Unordered list:

- First item
- Second item
  - Nested item
  - Another nested item

Ordered list:

1. Prepare the document
2. Open it in the viewer
3. Resize the editor and preview

Task list:

- [x] Open a Markdown document
- [x] Render a live preview
- [ ] Try a different color theme
- [ ] Copy a code sample

## Quotes and dividers

> Markdown can include blockquotes.
>
> They can contain **formatted text** and nested quotes:
>
> > This is a quote inside a quote.

---

## Links and images

This is a [reference-style link][syntax-guide]. Images use the same familiar Markdown syntax.

### Local images (embedded)

These two PNGs are stored in this Markdown file, so they don't need a separate file or a network request.

![Three colored tiles][local-tiles] ![Four palette swatches][local-palette]

### External images

These two PNGs are hosted by [Placehold](https://placehold.co/). Choose **Load remote images**
to display them when you have an internet connection.

![Placeholder image illustrating a preview](https://placehold.co/640x180/png?text=Markdown+Preview "An example remote image")

![External sample badge](https://placehold.co/160x48/0969da/ffffff/png?text=External+PNG "A second remote image")

[syntax-guide]: https://www.markdownguide.org/basic-syntax/ "Basic syntax reference"
[local-tiles]: data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAGAAAAAgCAIAAABiouoDAAAAbUlEQVR4nO3QMQ2AMBCG0QpBAk4QgB8cMNUC6jrB1AUBpJ0utMNLvvnuz0vlqeqUhi+YPECAAP0HtOxHSK1naz5Dat2/ry0kQIAAAQIECBAgQIAAAQIECBAgQIAAAQIECNDsQPoGCBAgQHUg0Au6TE7YEf7DzgAAAABJRU5ErkJggg==
[local-palette]: data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAGAAAAAgCAIAAABiouoDAAAAc0lEQVR4nO3QMQ2AMBRF0XphZMUJBvAAQUE94AshbExdEEBK8hfa4SR3fnk56bqLPkrNH3QeIECA/gMa5jVUbXTct1C1nWPJoWo7Z55CAQIECBAgQIAAAQIECBAgQIAAAQIECBAgQIB6B9I7QIAAASoNgR6EfoiY6SBxKQAAAABJRU5ErkJggg==

## Tables

| Feature | Example | Supported |
| :--- | :---: | ---: |
| **Inline code** | `const answer = 42;` | Yes |
| Tables | Left, centered, and right aligned | Yes |
| Long text | Words stay intact when printed | Yes |

## Code

Inline code is useful for short examples like `npm run build`.

Add a language after the opening fence for syntax highlighting. Use **Copy code** to copy only
the code, without the Markdown fences.

### JavaScript

```javascript
function greet(name) {
  const message = `Hello, ${name}!`;
  console.log(message);
  return message;
}

greet("Markdown");
```

### Python

```python
def fibonacci(count):
    numbers = [0, 1]
    while len(numbers) < count:
        numbers.append(numbers[-1] + numbers[-2])
    return numbers[:count]

print(fibonacci(8))
```

### Java

```java
public class Greeting {
    public static void main(String[] args) {
        String name = "Markdown";
        System.out.println("Hello, " + name + "!");
    }
}
```

### C++

```cpp
#include <iostream>
#include <string>

int main() {
    const std::string name = "Markdown";
    std::cout << "Hello, " << name << "!\n";
    return 0;
}
```

### C#

```csharp
using System;

string name = "Markdown";
Console.WriteLine($"Hello, {name}!");
```

### XML

```xml
<?xml version="1.0" encoding="UTF-8"?>
<viewer name="Markdown Viewer">
  <feature enabled="true">Syntax highlighting</feature>
  <feature enabled="true">Copy code</feature>
</viewer>
```

### JSON

```json
{
  "name": "Markdown Viewer",
  "features": ["live preview", "syntax highlighting", "copy code"],
  "ready": true
}
```

### Shell

```bash
echo "Try the Copy code button"
```

### Plain text and unknown languages

Unlabeled code and unsupported language names remain readable without syntax colors:

```text
This is plain text.
It can still be copied with one click.
```

## Inline HTML

Some safe HTML can be used alongside Markdown, such as keyboard labels:

Press <kbd>Ctrl</kbd> + <kbd>S</kbd> (or <kbd>Cmd</kbd> + <kbd>S</kbd> on macOS) to save.

The preview sanitizes rendered HTML for safety.

## Try it out

1. Choose **Open** and select this file.
2. Drag the divider to adjust the editor and preview.
3. Change the mode or color theme.
4. Click **Copy code** on a fenced code block.
5. Select **Contents** to jump to a heading. Check **Keep visible** to dock the outline while reading.
6. Press **Ctrl+F** to find text, then try **Replace** or **Replace all**.
7. Choose **Print** to preview the printable document.
