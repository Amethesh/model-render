# Cityform

Cityform turns a city model into a gallery of studio renders using your local Blender installation. It reads the original STL geometry. Rendering does not repair meshes, verify printability, or change the source files.

## Windows

Install Python 3.9 or newer and Blender 4.5 LTS. Extract or clone the entire project into a writable folder, then double-click **Launch Cityform.bat**. Keep the console open while rendering. Press Ctrl+C to stop the server.

The launcher checks for `py -3` or `python` and verifies that Blender reports version 4.5.x. It looks in `%ProgramFiles%\Blender Foundation\Blender 4.5\blender.exe`. For a portable or custom installation, set `BLENDER_PATH` to the full path of the executable. For example, run these commands in PowerShell from the project folder.

```powershell
$env:BLENDER_PATH = 'D:\Apps\Blender 4.5\blender.exe'
& '.\Launch Cityform.bat'
```

Windows uses CPU rendering by default. Use **Import model** to load your own city files. The sample cities are local to the original Mac.

## macOS

Double-click **Launch Cityform.command**. Keep its Terminal window open while using the studio.

## Using Cityform

1. The launcher opens [Cityform](http://127.0.0.1:8742/) in your browser. You can also use that link if the studio is already running.
2. Drop one model folder onto the page or use **Import model** to choose a folder or one or more STL files. A folder represents **one assembled city**. Pick the folder containing the parts directly. The browser accepts up to 100 STLs and 1 GB in one import.
3. Click a thumbnail to inspect that camera. The small checkboxes control which views will export. Use the arrow keys to switch views. Zoom and drag inspect the image without changing the export.
4. Pick a palette, edit any color square, adjust the backdrop and camera rotation, and choose a size. Cityform remembers your chosen aspect ratio in this browser across reloads, imports, settings resets and lighting changes. Opening a saved render shows its original ratio without overwriting your preference.
5. Cityform automatically prepares smaller previews when you open a model or change its appearance. Click **Color**, **Clay** or **Wireframe** to preview that type and include it in the final render. Untick any type you don't need. Only the final render button starts a full-resolution export.
6. Click **Render**. Use **Download ZIP** below the button for the full set, or **Download image** on the preview for the one on screen. Before you render, **Download image** saves the smaller preview. Every finished set is also in `exports/`. **My renders** reopens studio exports. Click the pencil beside the model name to change the export name.

The local service listens only on 127.0.0.1. Close it with Control-C in its Terminal window. If the launcher is unavailable, run `python3 server.py --open` in this directory. This installation uses macOS Python 3.9+ and Blender 4.5 LTS at `/Applications/Blender.app`. You can set `BLENDER_PATH` to another Blender executable. No Python packages, remote uploads or API keys are needed.

## Framed product photos

Choose **Hero** with **Sunlight**, the **Chalk** background, the **Harbour** palette and a **4:5** portrait crop for the new default cover image. A large distant light casts a diagonal shadow. A translucent shade softens the top corner, and contact shading grounds the frame. The Sunlight preset also adds soft edge highlights, local contrast and fine grain in Blender.

**Exposure** adjusts brightness from −1 to +1 EV in tenths of a stop. Start at 0.0 EV. If neighboring white roofs blend together, try −0.2 EV. If a dark palette needs more detail, try +0.2 EV. Release the slider to update the preview.

**Daylight** and **Daylight left** retain the earlier lighting setups. **Studio** restores the original orthographic cameras. Controls and labels appear only in the interface. The PNGs contain no added text or branding.

Turn **Black frame** on or off in Render settings. The app includes a copy of your supplied `frame.stl` in `assets/`. It fits the longest horizontal side of each city to a 200 mm span within the frame's 200.6 mm opening for the render. It raises thin tiles on a simulated backing so they stay visible. This is a presentation choice, not a physical fit test. The model and frame files remain unchanged.

**Frame backing** colors the surface under the tile. For open coastal cutouts without a water mesh you can choose pale blue, such as `#7fcce7`. This surface is only visible with the frame enabled. **Water** controls the actual `water.stl` geometry, both with and without a frame.

## Clay and wireframe

Color exports all checked views. Clay and Wireframe each use the first two checked views in camera order, normally **Hero** and **Close-up**. Use **Choose views** to change the selection in Color. A single checked view gives one image per enabled type. With all cameras and types enabled, the ZIP contains 10 images. The same limits apply to the command line.

**Clay** looks like Blender's Solid viewport. It uses the Workbench engine to show the model and frame in neutral gray on a plain dark gray background, with cavity shading to bring out edges. It has no floor, colors or studio lighting, so palette, background, lighting color and exposure don't change it. The lighting style still sets the camera angle.

**Wireframe** draws the edges of the original STL triangles on a pale surface and keeps your lighting and background. The frame stays plain because its wood grain is too dense to show as lines.

## Experimental Tabletop lighting

Choose **Lighting → Tabletop** or open [the Tabletop demo](http://127.0.0.1:8742/#tabletop). It starts with Porcelain colors, a matching backing and your saved aspect ratio, defaulting to a square crop. You can still change the palette, exposure, camera rotation, aspect ratio and frame. Tabletop uses an oak surface in place of the background color. Switching back restores your previous palette, backing and crop.

* **Hero** focuses on your model. Leave **Rear tile** at **None** for a solo product photo. To show a collection, choose an imported city behind it, then optionally another in front. Import one city at a time and load the main model last.
* **Top view** shows a single city in full. With a rear tile it crops into the two frames, especially useful at **4:5**.
* **Close-up** focuses on the landmark with a book in the background. Try a **35°** rotation for Sagrada Família.
* **Rear**, **Profile** and **Aerial** show only the main city.

The wood grain, print layers, book and lighting are simulated. Neighboring tiles are scaled to the same width for presentation. Label these images as renders and make clear which city files your listing includes.

## Preparing files

Use Z-up STLs sharing the same origin and scale. Cityform fits all the parts together as a group. A single merged STL has one material. For independent colors use separate parts.

| File | Material |
| --- | --- |
| main-building.stl | Landmark and close-up target |
| main-building/*.stl | Individual landmark pieces, with optional filename colors |
| small-building.stl | Surrounding buildings |
| terrain.stl | Terrain |
| roads.stl | Roads |
| trees.stl | Trees |
| grass.stl | Grass |
| water.stl | Water |
| Other STL files | Shared model material |

Case, spaces and underscores are accepted. Cityform automatically excludes `boolean_cube.stl` and `frame.stl` from the city layers. With no landmark layer, detail cameras estimate a subject from the tallest vertices.

### Filename colors and multicolor landmarks

Import the whole city folder to include its surroundings. Cityform combines the aligned STLs directly inside its `main-building` subfolder as one landmark for close-ups. If that subfolder contains city STLs, Cityform skips the merged `main-building.stl`. An empty or missing subfolder falls back to the merged file. Importing the `main-building` folder itself loads just the landmark.

Add a six-digit hex color to any STL in the city folder or its `main-building` subfolder. For example, `small-building-6F5034.stl` and `terrain-6F5034.stl` share the same brown while keeping their separate Buildings and Terrain roles. Inside `main-building`, filenames such as `base-C12E1F.stl` and `tip-FFFFFF.stl` set the landmark colors.

Filename colors take priority over the palette, including Porcelain. Parts without a color suffix use the palette swatch for their role. Expand **model parts** or **landmark parts** in the material settings to adjust individual colors or restore filename colors. Clay and Wireframe retain their neutral finishes.

## A queue of cities

Run the following in Terminal from this project. Each argument represents a separate model. You can drag paths from Finder into Terminal. Enter the model paths before any flags.

```sh
python3 batch.py "/path/to/city-one" "/path/to/city-two" "/path/to/city-three.stl"
python3 batch.py "/path/to/city-one" --palette Porcelain --background Slate --rotation -45 --views hero detail plan
python3 batch.py "/path/to/city" --style Sunlight --background Chalk --exposure -0.2 --views hero
python3 batch.py "/path/to/city" --style Tabletop --neighbor "/path/to/rear" --neighbor "/path/to/front" --views hero detail
python3 batch.py "/path/to/city" --no-frame --ratio 4:5 --views hero
python3 batch.py "/path/to/city" --frame --backing '#7fcce7' --style 'Daylight left' --views hero
python3 batch.py "/path/to/city" --finishes color clay wireframe --views hero detail
python3 batch.py --help
```

The command processes models sequentially and saves each set in its own folder under `exports/`. Command-line sets are independent of the studio history.

## Storage and privacy

Cityform keeps imported copies, Blender logs, previews and studio history in the hidden `.work/` directory beside the launcher. Allow free disk space for these plus the exported PNGs and ZIP. With the server stopped, you can move `.work/` to the Trash to clear all local history and cached files. Finished sets in `exports/` and original STLs are separate. The starter model uses Liverpool v2 on this Mac, falling back to the Sagrada Família folder when available.

## Listing the model

The **CGTrader listing** bar above the preview shows the current title. Choose **Edit and copy listing** there, or **Edit CGTrader listing** after rendering. Cityform uses the folder name or first STL filename for the model name. Use the pencil to rename it first if you need to add a city or landmark. Edit the generated title, description and tags, copy any field, or save all three as a text file. Edits stay in this browser for that model and name. **Reset draft** restores the template.

**Tags** combines printing and architecture keywords with the model name. Cityform recognizes a few example locations, including Sagrada Família and Lower Manhattan. For other places, use a name like `Paris – Eiffel Tower` to suggest separate tags or add them directly in the comma-separated field. Review the place names before publishing.

The description opens in a formatted preview. Choose **Edit** to change the wording or wrap text in `**double asterisks**` for bold. **Copy description** provides rich text for compatible editors and Markdown for plain-text fields. The text download also keeps the Markdown.

The draft describes the city parts detected in the STL files, a printable frame and a 3MF file with colors assigned. Hiding the frame in a render leaves it in the listing. Check the draft against the files you plan to sell. Supply the frame, STLs and colored 3MF separately when publishing. Cityform generates images and listing text only.

Use a clear full view as the cover. Show the landmark up close, the entire street layout from above, and the height from the side. Describe the images as digital renders. Add real print photos to show actual surface detail, size and assembly. Include dimensions and print settings verified in your slicer. STL files do not reliably specify physical units.

[CGTrader's print showcase guide](https://www.cgtrader.com/blog/how-to-showcase-your-3d-print-models-for-maximum-impact) recommends a consistent gallery that includes neutral backgrounds and several views, with real prints alongside renders. [Cults' publishing advice](https://cults3d.com/en/pages/advice-publishing-3d-file) also emphasizes evidence of a successful print. [CGTrader's publisher help](https://help.cgtrader.com/hc/en-us/articles/360015139237-How-to-publish-3D-models) explains how to put your cover first.

Run the local tests with `python3 -m unittest discover -s tests -v`.
