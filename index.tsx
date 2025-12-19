
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { GoogleGenAI, Type } from '@google/genai';
import { sanitizeHtml } from 'safevalues';
import { setElementInnerHtml } from 'safevalues/dom';

// --- TYPE DEFINITIONS ---
declare global {
    interface Window {
        regenerateSectionImage: (pageIdx: number, sectionIdx: number, newPrompt: string) => Promise<void>;
        handleFileUpload: (input: HTMLInputElement, imgId: string) => void;
        html2pdf: any;
    }
}

// --- DATA STRUCTURES ---

enum SectionType {
  INTRO = 'intro',
  CONCEPT = 'concept',
}

interface Section {
  title: string;
  content: string; // HTML string with <ul>, <li>, <strong>, etc.
  type: SectionType;
  imagePrompt?: string; // Prompt for generating the image
  imageBase64?: string; // The generated image data
}

interface Page {
  pageNumber: number;
  sections: Section[];
}

interface SummaryWorksheet {
  title: string;
  grade: string;
  subject: string;
  pages: Page[];
}

// --- DOM ELEMENT REFERENCES ---
const gradeSelect = document.getElementById('grade-select') as HTMLSelectElement;
const subjectSelect = document.getElementById('subject-select') as HTMLSelectElement;
const countrySelect = document.getElementById('country-select') as HTMLSelectElement;
const descriptionInput = document.getElementById('description-input') as HTMLTextAreaElement;
const pdfUpload = document.getElementById('pdf-upload') as HTMLInputElement;
const generateBtn = document.getElementById('generate-btn') as HTMLButtonElement;
const loader = document.getElementById('loader') as HTMLDivElement;
const loadingStatus = document.getElementById('loading-status') as HTMLParagraphElement;
const placeholder = document.getElementById('placeholder') as HTMLDivElement;
const lessonPreviewContainer = document.getElementById('lesson-preview-container') as HTMLDivElement;
const previewFrame = document.getElementById('preview-frame') as HTMLIFrameElement;
const downloadHtmlBtn = document.getElementById('download-html-btn') as HTMLButtonElement;
const downloadPdfBtn = document.getElementById('download-pdf-btn') as HTMLButtonElement;
const errorMessage = document.getElementById('error-message') as HTMLDivElement;
const generateBtnText = generateBtn.querySelector('.btn-text') as HTMLSpanElement;

// --- STATE ---
let ai: GoogleGenAI;
let currentWorksheetData: SummaryWorksheet | null = null;

// --- Initialize Gemini API ---
try {
  ai = new GoogleGenAI({ apiKey: process.env.API_KEY! });
} catch (error) {
  console.error(error);
}

// --- CORE FUNCTIONS ---

function setLoading(isLoading: boolean, status: string = '') {
  generateBtn.disabled = isLoading;

  if (isLoading) {
    placeholder.style.display = 'none';
    lessonPreviewContainer.style.display = 'none';
    loader.style.display = 'block';
    generateBtnText.textContent = 'Generating...';
    loadingStatus.textContent = status;
  } else {
    loader.style.display = 'none';
    generateBtnText.textContent = 'Generate Summary';
  }
}

function clearError() {
    errorMessage.style.display = 'none';
    setElementInnerHtml(errorMessage, sanitizeHtml(''));
}

function showError(message: string) {
  setElementInnerHtml(errorMessage, sanitizeHtml(message));
  errorMessage.style.display = 'block';
}

function fileToBase64(file: File): Promise<{base64: string, mimeType: string}> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = () => {
        const result = reader.result as string;
        const parts = result.split(',');
        const mimeType = parts[0].match(/:(.*?);/)![1];
        const base64 = parts[1];
        resolve({ base64, mimeType });
    };
    reader.onerror = (error) => reject(error);
  });
}

/**
 * Generates an image based on a text prompt using Gemini.
 */
async function generateImage(prompt: string): Promise<string | null> {
    try {
        const response = await ai.models.generateContent({
            model: 'gemini-2.5-flash-image',
            contents: { parts: [{ text: `Educational diagram for children: ${prompt}. Clean minimalist style, flat illustration, white background, high contrast, scientific/educational book style.` }] },
            config: {
                imageConfig: { aspectRatio: "16:9" } 
            }
        });
        
        for (const part of response.candidates?.[0]?.content?.parts || []) {
            if (part.inlineData) {
                return part.inlineData.data;
            }
        }
    } catch (error) {
        console.warn('Failed to generate image for prompt:', prompt, error);
    }
    return null;
}

// --- IMAGE REGENERATION LOGIC (Exposed to Window) ---

window.regenerateSectionImage = async (pageIdx: number, sectionIdx: number, newPrompt: string) => {
    if (!previewFrame.contentDocument) return;

    const imgId = `img-${pageIdx}-${sectionIdx}`;
    const btnId = `btn-${pageIdx}-${sectionIdx}`;
    const imgElement = previewFrame.contentDocument.getElementById(imgId) as HTMLImageElement;
    const btnElement = previewFrame.contentDocument.getElementById(btnId) as HTMLButtonElement;

    if (!imgElement || !btnElement) return;

    const originalBtnText = btnElement.innerText;
    btnElement.innerText = 'Generating...';
    btnElement.disabled = true;
    imgElement.style.opacity = '0.5';

    try {
        const base64 = await generateImage(newPrompt);
        if (base64) {
            imgElement.src = `data:image/png;base64,${base64}`;
        } else {
            alert('Failed to generate image. Please try a different prompt.');
        }
    } catch (e) {
        console.error(e);
        alert('Error regenerating image.');
    } finally {
        btnElement.innerText = originalBtnText;
        btnElement.disabled = false;
        imgElement.style.opacity = '1';
    }
};

/**
 * The main function to generate the PDF summary worksheet.
 */
async function generateSummary() {
  if (!ai) {
    showError('AI service is not available.');
    return;
  }

  const grade = gradeSelect.value;
  const subject = subjectSelect.value;
  const country = countrySelect.value;
  const description = descriptionInput.value.trim();
  const uploadedPdf = pdfUpload.files?.[0];

  if (!uploadedPdf) {
    showError('Please upload a PDF to generate the summary.');
    return;
  }

  clearError();
  setLoading(true, 'Analyzing context and generating revision notes...');

  try {
    const sectionSchema = {
        type: Type.OBJECT,
        properties: {
            title: { type: Type.STRING },
            content: { type: Type.STRING },
            type: { 
                type: Type.STRING, 
                enum: [SectionType.INTRO, SectionType.CONCEPT]
            },
            imagePrompt: { type: Type.STRING }
        },
        required: ["title", "content", "type"]
    };

    const pageSchema = {
        type: Type.OBJECT,
        properties: {
            pageNumber: { type: Type.INTEGER },
            sections: { type: Type.ARRAY, items: sectionSchema }
        },
        required: ["pageNumber", "sections"]
    };

    const worksheetSchema = {
        type: Type.OBJECT,
        properties: {
            title: { type: Type.STRING },
            grade: { type: Type.STRING },
            subject: { type: Type.STRING },
            pages: { type: Type.ARRAY, items: pageSchema }
        },
        required: ["title", "grade", "subject", "pages"]
    };
    
    const contentParts: ({ text: string } | { inlineData: { data: string; mimeType: string } })[] = [];
    
    const { base64, mimeType } = await fileToBase64(uploadedPdf);
    contentParts.push({
        inlineData: {
            data: base64,
            mimeType: mimeType
        }
    });

    const textPrompt = `You are an expert educational content creator. Create a STICKY 2-PAGE Revision Notes Summary based on the provided PDF.
    Grade: ${grade}, Subject: ${subject}, Region: ${country}.
    ${description ? `ADDITIONAL FOCUS/INSTRUCTIONS: ${description}` : ''}
    
    CRITICAL REQUIREMENTS:
    1. SOURCE OF TRUTH: Use ONLY information from the PDF.
    2. STRUCTURE: 
       - Strictly 2 pages.
       - Each page must have EXACTLY 2-3 key sections.
    3. DENSITY CONTROL (CRITICAL): Ensure all sections fit on an A4 page without overlapping the footer.
       - Use max 4-5 bullet points per section.
       - Total text per page should be around 200-250 words.
    4. LANGUAGE: Simplified, clear, and high-impact.
    
    Formatting:
    - HTML tags only (<ul>, <li>, <strong class="highlight">).
    - Provide 'imagePrompt' for visual concepts.
    `;
      
    contentParts.unshift({ text: textPrompt });

    const response = await ai.models.generateContent({
      model: 'gemini-3-flash-preview',
      contents: { parts: contentParts },
      config: {
        responseMimeType: 'application/json',
        responseSchema: worksheetSchema
      },
    });

    const worksheetData = JSON.parse(response.text) as SummaryWorksheet;
    currentWorksheetData = worksheetData;

    setLoading(true, 'Creating visualizations...');
    
    const imagePromises: Promise<void>[] = [];
    for (const page of worksheetData.pages) {
        for (const section of page.sections) {
            if (section.imagePrompt && section.imagePrompt.length > 5) {
                 imagePromises.push(
                    generateImage(section.imagePrompt).then(base64 => {
                        if (base64) {
                            section.imageBase64 = base64;
                        }
                    })
                 );
            }
        }
    }
    await Promise.all(imagePromises);

    const initialHtml = generateWorksheetHtml(worksheetData);
    if (previewFrame.contentWindow) {
        previewFrame.srcdoc = initialHtml;
    }
    
    lessonPreviewContainer.style.display = 'flex';

  } catch (error) {
    console.error('Error generating summary:', error);
    showError(`An error occurred. Please try again.`);
  } finally {
    setLoading(false);
  }
}

function getSectionStyle(type: SectionType): string {
    switch (type) {
        case SectionType.INTRO: return 'bg-blue-50 border-blue-200';
        case SectionType.CONCEPT: return 'bg-yellow-50 border-yellow-300';
        default: return 'bg-gray-50 border-gray-200';
    }
}

function generateWorksheetHtml(data: SummaryWorksheet): string {
    const pagesHtml = data.pages.map((page, pIdx) => {
        const sectionsHtml = page.sections.map((section, sIdx) => {
            const colorClasses = getSectionStyle(section.type);
            let imageHtml = '';
            if (section.imagePrompt) {
                 const placeholderSvg = `data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iNjAwIiBoZWlnaHQ9IjQwMCIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48cmVjdCB3aWR0aD0iMTAwJSIgaGVpZ2h0PSIxMDAlIiBmaWxsPSIjZjNmNGY2Ii8+PHRleHQgeD0iNTAlIiB5PSI1MCUiIGZvbnQtZmFtaWx5PSJzYW5zLXNlcmlmIiBmb250LXNpemU9IjE0IiBmaWxsPSIjOWNhM2FmIiB0ZXh0LWFuY2hvcj0ibWlkZGxlIiBkeT0iLjNlbSI+R2VuZXJhdGluZyBWaXN1YWwuLi48L3RleHQ+PC9zdmc+`;
                 const currentImageSrc = section.imageBase64 
                    ? `data:image/png;base64,${section.imageBase64}` 
                    : placeholderSvg;

                 imageHtml = `
                   <div class="my-3 text-center section-visual">
                        <img id="img-${pIdx}-${sIdx}" src="${currentImageSrc}" alt="Diagram" class="max-w-80 rounded shadow-sm border border-gray-100 mx-auto object-contain" style="max-height: 120px;">
                        <div class="no-print mt-2 flex justify-center gap-2">
                            <button id="btn-${pIdx}-${sIdx}" onclick="window.parent.regenerateSectionImage(${pIdx}, ${sIdx}, '${section.imagePrompt.replace(/'/g, "\\'")}')" class="bg-indigo-600 text-white text-xs px-2 py-1 rounded hover:bg-indigo-700 transition-colors">Regenerate</button>
                        </div>
                   </div>`;
            }

            return `
                <div class="p-4 rounded-lg border-l-4 ${colorClasses} mb-4 section-card" style="break-inside: avoid;">
                    <h3 class="text-xl font-bold text-gray-800 mb-2">${section.title}</h3>
                    <div class="text-gray-700 leading-relaxed text-sm">${section.content}</div>
                    ${imageHtml}
                </div>
            `;
        }).join('');

        return `
            <div class="page-container" contenteditable="true">
                <header class="text-center border-b-2 pb-2 mb-4">
                    <h1 class="text-2xl font-bold text-indigo-700">${data.title}</h1>
                    <p class="text-gray-500 text-sm font-semibold">${data.subject} | Grade ${data.grade}</p>
                </header>
                <main class="page-main-content">${sectionsHtml}</main>
                <footer class="bottom-footer no-print-absolute">
                    <span class="page-number-text">Page ${page.pageNumber}</span>
                </footer>
            </div>
        `;
    }).join('');

    return `
<!DOCTYPE html>
<html>
<head>
    <meta charset="UTF-8">
    <style>
        :root {
          --indigo-700: #4338ca;
          --indigo-600: #4f46e5;
          --gray-100: #f3f4f6;
          --gray-200: #e5e7eb;
          --gray-300: #d1d5db;
          --gray-400: #9ca3af;
          --gray-500: #6b7280;
          --gray-700: #374151;
          --gray-800: #1f2937;
          --blue-50: #eff6ff;
          --blue-200: #bfdbfe;
          --yellow-50: #fefce8;
          --yellow-300: #fde047;
        }
        @page { size: A4; margin: 0; }
        body { 
          font-family: 'Inter', system-ui, -apple-system, sans-serif; 
          background-color: #f3f4f6; 
          margin: 0; 
          display: flex; 
          flex-direction: column; 
          align-items: center; 
          padding: 2rem 0;
          -webkit-print-color-adjust: exact;
        }
        .highlight { color: var(--indigo-700); font-weight: 600; background-color: #eef2ff; padding: 0 4px; border-radius: 2px; }
        .page-container { 
          background: white; 
          width: 210mm; 
          height: 297mm; 
          box-sizing: border-box; 
          padding: 1.25cm 1.5cm; 
          margin-bottom: 20px; 
          position: relative; 
          box-shadow: 0 4px 10px rgba(0,0,0,0.1);
          overflow: hidden;
          display: flex;
          flex-direction: column;
        }
        .page-main-content {
          flex-grow: 1;
          padding-bottom: 2cm; /* Increased space reserved for footer */
          overflow: hidden;
        }
        .bottom-footer {
          position: absolute;
          bottom: 1cm;
          left: 0;
          right: 0;
          text-align: center;
          background: white; /* Block any background colors from sections that might overflow slightly */
          padding-top: 10px;
        }
        .page-number-text {
          color: var(--gray-400);
          font-size: 0.75rem;
          font-weight: 500;
        }
        .text-center { text-align: center; }
        .text-2xl { font-size: 1.5rem; line-height: 2rem; }
        .text-xl { font-size: 1.25rem; line-height: 1.75rem; }
        .text-sm { font-size: 0.9rem; line-height: 1.4rem; }
        .text-xs { font-size: 0.75rem; line-height: 1rem; }
        .font-bold { font-weight: 700; }
        .font-semibold { font-weight: 600; }
        .text-indigo-700 { color: var(--indigo-700); }
        .text-gray-400 { color: var(--gray-400); }
        .text-gray-500 { color: var(--gray-500); }
        .text-gray-700 { color: var(--gray-700); }
        .text-gray-800 { color: var(--gray-800); }
        .bg-indigo-600 { background-color: var(--indigo-600); }
        .text-white { color: white; }
        .border-b-2 { border-bottom-width: 2px; border-bottom-style: solid; border-color: var(--gray-100); }
        .pb-2 { padding-bottom: 0.5rem; }
        .mb-2 { margin-bottom: 0.5rem; }
        .mb-4 { margin-bottom: 1rem; }
        .my-3 { margin-top: 0.75rem; margin-bottom: 0.75rem; }
        .mt-2 { margin-top: 0.5rem; }
        .p-4 { padding: 1rem; }
        .rounded { border-radius: 0.25rem; }
        .rounded-lg { border-radius: 0.5rem; }
        .border-l-4 { border-left-width: 4px; border-left-style: solid; }
        .border-gray-100 { border: 1px solid var(--gray-100); }
        .bg-blue-50 { background-color: var(--blue-50); }
        .border-blue-200 { border-color: var(--blue-200); }
        .bg-yellow-50 { background-color: var(--yellow-50); }
        .border-yellow-300 { border-color: var(--yellow-300); }
        .leading-relaxed { line-height: 1.6; }
        .max-w-80 { max-width: 80%; }
        .mx-auto { margin-left: auto; margin-right: auto; }
        .object-contain { object-fit: contain; }
        .flex { display: flex; }
        .justify-center { justify-content: center; }
        .gap-2 { gap: 0.5rem; }
        .shadow-sm { box-shadow: 0 1px 2px 0 rgba(0, 0, 0, 0.05); }
        ul { padding-left: 1.5rem; margin-top: 0.5rem; }
        li { margin-bottom: 0.4rem; }
        
        @media print {
          body { background: white; padding: 0; }
          .page-container { margin: 0; box-shadow: none; page-break-after: always; }
          .no-print { display: none !important; }
        }
    </style>
</head>
<body>
    <div id="worksheet-content">${pagesHtml}</div>
</body>
</html>`;
}

function handleDownloadHtml() {
    if (!previewFrame.contentDocument) return;
    const docClone = previewFrame.contentDocument.documentElement.cloneNode(true) as HTMLElement;
    docClone.querySelectorAll('[contenteditable]').forEach(el => el.removeAttribute('contenteditable'));
    docClone.querySelectorAll('.no-print').forEach(el => el.remove());
    const blob = new Blob([`<!DOCTYPE html>\n${docClone.outerHTML}`], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${currentWorksheetData?.title || 'Summary'}.html`;
    a.click();
    URL.revokeObjectURL(url);
}

/**
 * Handle PDF Download with correct A4 alignment and page breaks.
 */
async function handleDownloadPdf() {
    if (!previewFrame.contentDocument || !window.html2pdf) return;

    const iframeDoc = previewFrame.contentDocument;
    const worksheetContent = iframeDoc.getElementById('worksheet-content');
    if (!worksheetContent) return;

    const tempContainer = document.createElement('div');
    Object.assign(tempContainer.style, {
        position: 'fixed',
        left: '-10000px',
        top: '0',
        width: '210mm',
        background: 'white',
        zIndex: '-1'
    });

    const styles = iframeDoc.querySelectorAll('style, link');
    styles.forEach(s => tempContainer.appendChild(s.cloneNode(true)));

    const clone = worksheetContent.cloneNode(true) as HTMLElement;
    clone.querySelectorAll('.no-print').forEach(el => el.remove());
    clone.querySelectorAll('[contenteditable]').forEach(el => el.removeAttribute('contenteditable'));

    const pages = clone.querySelectorAll('.page-container');
    pages.forEach((page: any) => {
        Object.assign(page.style, {
            width: '210mm',
            height: '297mm',
            margin: '0',
            padding: '1.25cm 1.5cm',
            boxShadow: 'none',
            border: 'none',
            backgroundColor: 'white',
            position: 'relative',
            overflow: 'hidden',
            display: 'flex',
            flexDirection: 'column',
            pageBreakAfter: 'always'
        });
    });

    tempContainer.appendChild(clone);
    document.body.appendChild(tempContainer);

    await new Promise(resolve => setTimeout(resolve, 200));

    const opt = {
        margin: 0,
        filename: `${currentWorksheetData?.title?.replace(/\s+/g, '_') || 'Summary'}.pdf`,
        image: { type: 'jpeg', quality: 0.98 },
        html2canvas: { 
            scale: 2, 
            useCORS: true,
            letterRendering: true,
            width: 794,
            scrollY: 0,
            scrollX: 0,
            logging: false
        },
        jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
        pagebreak: { mode: ['css', 'legacy'] }
    };

    try {
        await window.html2pdf().set(opt).from(tempContainer).save();
    } catch (err) {
        console.error('PDF generation failed:', err);
        alert('PDF Export Error: Could not generate document. Please try again.');
    } finally {
        if (tempContainer.parentNode) {
            document.body.removeChild(tempContainer);
        }
    }
}

// --- EVENT LISTENERS ---
generateBtn.addEventListener('click', generateSummary);
downloadHtmlBtn.addEventListener('click', handleDownloadHtml);
downloadPdfBtn.addEventListener('click', handleDownloadPdf);

// --- INITIAL SETUP ---
function populateGradeSelect() {
  for (let i = 1; i <= 12; i++) {
    const option = document.createElement('option');
    option.value = String(i);
    option.textContent = `Grade ${i}`;
    gradeSelect.appendChild(option);
  }
}
populateGradeSelect();

export {};
