# AI PDF Summary Generator

A professional-grade web application designed to transform complex educational PDF documents into concise, visually engaging 2-page revision summaries. Built for students and educators, it leverages the Google Gemini 2.5 series models for intelligent text extraction, simplification, and automated diagram generation.

---

## 🚀 Key Features

- **Intelligent Summarization**: Automatically distills long PDFs into high-impact revision notes.
- **Educational Simplification**: Adjusts vocabulary and tone based on the selected Grade Level.
- **Automated Visuals**: Generates context-aware diagrams using AI for every key concept.
- **Live A4 Preview**: Interactive editor that mimics the final printed document.
- **Multi-Format Export**: Export results as high-fidelity A4 PDFs or portable HTML files.
- **Context Awareness**: Tailors content based on Subject and Country-specific curriculum styles.

---

## 🏗 Technical Pipeline

The application follows a linear processing pipeline to ensure data integrity and high-quality output:

1.  **Ingestion Phase**: User uploads a PDF; the file is converted into a Base64 string for processing.
2.  **Analysis Phase (Gemini 2.5 Flash)**:
    -   The model analyzes the PDF content alongside user metadata (Grade, Subject, Country).
    -   It produces a structured JSON response containing exactly two pages of content.
    -   Each page is split into "Intro" and "Concept" sections with specific titles and HTML-formatted body text.
3.  **Visualization Phase (Gemini 2.5 Flash Image)**:
    -   The system parses the `imagePrompt` fields from the JSON.
    -   Individual requests are sent to the image model to generate minimalist, white-background educational diagrams.
4.  **Rendering Phase**:
    -   An interactive `<iframe>` renders the A4 pages using Tailwind CSS.
    -   User can edit text directly or regenerate specific images.
5.  **Export Phase (html2pdf.js)**:
    -   The DOM is cloned, cleaned of UI elements, and precisely aligned to A4 coordinates.
    -   The `html2pdf.js` engine generates a multi-page PDF with 1:1 scaling.

---

## 🔄 User Flow

1.  **Configure**: Select Grade Level (1-12), Subject (Math, EVS, Science, etc.), and Country.
2.  **Upload**: Provide the source PDF document.
3.  **Generate**: Trigger the AI pipeline. A loader tracks analysis and visualization progress.
4.  **Review**: Scroll through the live A4 preview. You can click on any text to make quick manual adjustments.
5.  **Export**: Click "Download PDF" to receive a print-ready document.

---

## 🎛 User Inputs & Configuration

| Input | Description |
| :--- | :--- |
| **Grade Level** | Ranges from 1 to 12. Determines the complexity of vocabulary used. |
| **Subject** | Options include Math, Science, EVS, History, English, Physics, Chemistry, Biology. |
| **Country** | Contextualizes references (e.g., currency, units, or regional examples). |
| **PDF Upload** | The primary source of truth for the summary generation. |
| **Regenerate** | Individual "Regen" buttons on each image to tweak visual output. |

---

## 📏 Technical Dimensions & Standards

To ensure a "What You See Is What You Get" (WYSIWYG) experience, the following standards are strictly enforced:

-   **Page Size**: ISO A4 Standard (210mm × 297mm).
-   **Margins**: 1.5cm (approx. 56px) internal padding for print safety.
-   **Typography**: 'Poppins' Google Font for modern, readable educational text.
-   **Image Aspect Ratio**: 16:9 for diagrams, scaled to a maximum height of 140px to prevent page overflow.
-   **Output Constraints**:
    -   **Strictly 2 Pages**: The AI is instructed to fit all content within two A4 sheets.
    -   **Section Limit**: 2-3 key sections per page to prevent information overload.

---

## 🛠 Tech Stack

-   **Frontend**: TypeScript, Tailwind CSS, HTML5.
-   **AI Core**: `@google/genai` (Gemini 2.5 Flash & Gemini 2.5 Flash Image).
-   **PDF Engine**: `html2pdf.js` (Wrapper for `html2canvas` and `jsPDF`).
-   **Security**: `safevalues` for DOM sanitization.

---

## 📝 Usage Notes

-   **API Key**: Requires a valid `process.env.API_KEY` with access to Gemini models.
-   **Print Safety**: The "Download PDF" feature includes a cleaning layer that removes interactive buttons (Regen/Upload) from the final document.
