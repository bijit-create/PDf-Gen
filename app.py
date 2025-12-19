import streamlit as st
import os
from google import genai
from google.genai import types
from dotenv import load_dotenv
import base64
import json

# Load environment variables
load_dotenv()

# Configure Streamlit page
st.set_page_config(
    page_title="Lesson Summary Generator",
    page_icon="📚",
    layout="wide",
    initial_sidebar_state="expanded"
)

# --- CSS STYLES (Ported from index.tsx) ---
# We inject these styles into the Streamlit app to style the HTML preview
# Note: Streamlit's st.markdown(unsafe_allow_html=True) or st.components.v1.html can be used.
# For the preview, we will generate a full HTML string and use components.html to render it isolated.

# --- HELPER FUNCTIONS ---

def get_api_key():
    """Get API key from env or sidebar input."""
    api_key = os.getenv("GEMINI_API_KEY")
    if not api_key:
        if "GEMINI_API_KEY" in st.secrets:
            api_key = st.secrets["GEMINI_API_KEY"]
    return api_key

def init_client(api_key):
    if not api_key:
        return None
    return genai.Client(api_key=api_key)

def file_to_base64(uploaded_file):
    """Convert uploaded file to base64 string."""
    bytes_data = uploaded_file.getvalue()
    b64 = base64.b64encode(bytes_data).decode()
    mime_type = uploaded_file.type
    return b64, mime_type

def generate_image(client, prompt):
    """Generate an image using Gemini."""
    try:
        # Using a model capable of image generation. 
        # Adjust model name as needed based on availability.
        # The original used 'gemini-2.5-flash-image', we'll try 'gemini-2.0-flash-exp' or similar.
        response = client.models.generate_content(
            model='gemini-2.0-flash-exp', 
            contents=[
                types.Part.from_text(f"Educational diagram for children: {prompt}. Clean minimalist style, flat illustration, white background, high contrast, scientific/educational book style.")
            ],
            config=types.GenerateContentConfig(
                response_mime_type="image/jpeg",
                response_modalities=["IMAGE"]
            )
        )
        
        # The SDK returns the image bytes directly in the response for image generation models usually,
        # or as inline data.
        if response.candidates and response.candidates[0].content.parts:
            for part in response.candidates[0].content.parts:
                if part.inline_data:
                    return part.inline_data.data # This is base64 bytes usually
        
        # Fallback/Alternative check depending on SDK version behavior for images
        # If the SDK returns bytes directly (some versions do):
        # return base64.b64encode(response.image).decode()
        
        return None
    except Exception as e:
        print(f"Image generation error: {e}")
        return None

def generate_summary(client, pdf_file, grade, subject, country, description):
    """Generate the summary content from PDF."""
    
    b64_pdf, mime_pdf = file_to_base64(pdf_file)
    
    # Define Schema
    section_schema = {
        "type": "OBJECT",
        "properties": {
            "title": {"type": "STRING"},
            "content": {"type": "STRING"},
            "type": {
                "type": "STRING",
                "enum": ["intro", "concept"]
            },
            "imagePrompt": {"type": "STRING"}
        },
        "required": ["title", "content", "type"]
    }

    page_schema = {
        "type": "OBJECT",
        "properties": {
            "pageNumber": {"type": "INTEGER"},
            "sections": {"type": "ARRAY", "items": section_schema}
        },
        "required": ["pageNumber", "sections"]
    }

    worksheet_schema = {
        "type": "OBJECT",
        "properties": {
            "title": {"type": "STRING"},
            "grade": {"type": "STRING"},
            "subject": {"type": "STRING"},
            "pages": {"type": "ARRAY", "items": page_schema}
        },
        "required": ["title", "grade", "subject", "pages"]
    }

    text_prompt = f"""You are an expert educational content creator. Create a STICKY 2-PAGE Revision Notes Summary based on the provided PDF.
    Grade: {grade}, Subject: {subject}, Region: {country}.
    {f"ADDITIONAL FOCUS/INSTRUCTIONS: {description}" if description else ""}
    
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
    """

    try:
        response = client.models.generate_content(
            model='gemini-2.0-flash-exp',
            contents=[
                types.Part.from_text(text_prompt),
                types.Part.from_bytes(base64.b64decode(b64_pdf), mime_type=mime_pdf)
            ],
            config=types.GenerateContentConfig(
                response_mime_type='application/json',
                response_schema=worksheet_schema
            )
        )
        
        return json.loads(response.text)
    except Exception as e:
        st.error(f"Error generating summary: {e}")
        return None

def get_section_style(section_type):
    if section_type == 'intro':
        return 'bg-blue-50 border-blue-200'
    elif section_type == 'concept':
        return 'bg-yellow-50 border-yellow-300'
    else:
        return 'bg-gray-50 border-gray-200'

def generate_html(data):
    """Generate the full HTML for the worksheet."""
    
    pages_html = ""
    for p_idx, page in enumerate(data.get('pages', [])):
        sections_html = ""
        for s_idx, section in enumerate(page.get('sections', [])):
            color_classes = get_section_style(section.get('type'))
            
            image_html = ""
            if section.get('imageBase64'):
                image_src = f"data:image/png;base64,{section['imageBase64']}"
                image_html = f"""
                   <div class="my-3 text-center section-visual">
                        <img src="{image_src}" alt="Diagram" class="max-w-80 rounded shadow-sm border border-gray-100 mx-auto object-contain" style="max-height: 120px;">
                   </div>"""
            elif section.get('imagePrompt'):
                 # Placeholder if image failed or not generated yet (though we generate before calling this in Python)
                 image_html = f"""<div class="text-xs text-gray-400 italic text-center my-2">[Visual: {section['imagePrompt']}]</div>"""

            sections_html += f"""
                <div class="p-4 rounded-lg border-l-4 {color_classes} mb-4 section-card" style="break-inside: avoid;">
                    <h3 class="text-xl font-bold text-gray-800 mb-2">{section.get('title')}</h3>
                    <div class="text-gray-700 leading-relaxed text-sm">{section.get('content')}</div>
                    {image_html}
                </div>
            """
        
        pages_html += f"""
            <div class="page-container">
                <header class="text-center border-b-2 pb-2 mb-4">
                    <h1 class="text-2xl font-bold text-indigo-700">{data.get('title')}</h1>
                    <p class="text-gray-500 text-sm font-semibold">{data.get('subject')} | Grade {data.get('grade')}</p>
                </header>
                <main class="page-main-content">{sections_html}</main>
                <footer class="bottom-footer">
                    <span class="page-number-text">Page {page.get('pageNumber')}</span>
                </footer>
            </div>
        """

    full_html = f"""
<!DOCTYPE html>
<html>
<head>
    <meta charset="UTF-8">
    <style>
        :root {{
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
        }}
        @page {{ size: A4; margin: 0; }}
        body {{ 
          font-family: 'Inter', system-ui, -apple-system, sans-serif; 
          background-color: #f3f4f6; 
          margin: 0; 
          display: flex; 
          flex-direction: column; 
          align-items: center; 
          padding: 2rem 0;
          -webkit-print-color-adjust: exact;
        }}
        .highlight {{ color: var(--indigo-700); font-weight: 600; background-color: #eef2ff; padding: 0 4px; border-radius: 2px; }}
        .page-container {{ 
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
        }}
        .page-main-content {{
          flex-grow: 1;
          padding-bottom: 2cm;
          overflow: hidden;
        }}
        .bottom-footer {{
          position: absolute;
          bottom: 1cm;
          left: 0;
          right: 0;
          text-align: center;
          background: white;
          padding-top: 10px;
        }}
        .page-number-text {{
          color: var(--gray-400);
          font-size: 0.75rem;
          font-weight: 500;
        }}
        .text-center {{ text-align: center; }}
        .text-2xl {{ font-size: 1.5rem; line-height: 2rem; }}
        .text-xl {{ font-size: 1.25rem; line-height: 1.75rem; }}
        .text-sm {{ font-size: 0.9rem; line-height: 1.4rem; }}
        .text-xs {{ font-size: 0.75rem; line-height: 1rem; }}
        .font-bold {{ font-weight: 700; }}
        .font-semibold {{ font-weight: 600; }}
        .text-indigo-700 {{ color: var(--indigo-700); }}
        .text-gray-400 {{ color: var(--gray-400); }}
        .text-gray-500 {{ color: var(--gray-500); }}
        .text-gray-700 {{ color: var(--gray-700); }}
        .text-gray-800 {{ color: var(--gray-800); }}
        .bg-indigo-600 {{ background-color: var(--indigo-600); }}
        .text-white {{ color: white; }}
        .border-b-2 {{ border-bottom-width: 2px; border-bottom-style: solid; border-color: var(--gray-100); }}
        .pb-2 {{ padding-bottom: 0.5rem; }}
        .mb-2 {{ margin-bottom: 0.5rem; }}
        .mb-4 {{ margin-bottom: 1rem; }}
        .my-3 {{ margin-top: 0.75rem; margin-bottom: 0.75rem; }}
        .mt-2 {{ margin-top: 0.5rem; }}
        .p-4 {{ padding: 1rem; }}
        .rounded {{ border-radius: 0.25rem; }}
        .rounded-lg {{ border-radius: 0.5rem; }}
        .border-l-4 {{ border-left-width: 4px; border-left-style: solid; }}
        .border-gray-100 {{ border: 1px solid var(--gray-100); }}
        .bg-blue-50 {{ background-color: var(--blue-50); }}
        .border-blue-200 {{ border-color: var(--blue-200); }}
        .bg-yellow-50 {{ background-color: var(--yellow-50); }}
        .border-yellow-300 {{ border-color: var(--yellow-300); }}
        .leading-relaxed {{ line-height: 1.6; }}
        .max-w-80 {{ max-width: 80%; }}
        .mx-auto {{ margin-left: auto; margin-right: auto; }}
        .object-contain {{ object-fit: contain; }}
        .flex {{ display: flex; }}
        .justify-center {{ justify-content: center; }}
        .gap-2 {{ gap: 0.5rem; }}
        .shadow-sm {{ box-shadow: 0 1px 2px 0 rgba(0, 0, 0, 0.05); }}
        ul {{ padding-left: 1.5rem; margin-top: 0.5rem; }}
        li {{ margin-bottom: 0.4rem; }}
        
        @media print {{
          body {{ background: white; padding: 0; }}
          .page-container {{ margin: 0; box-shadow: none; page-break-after: always; }}
        }}
    </style>
</head>
<body>
    <div id="worksheet-content">{pages_html}</div>
</body>
</html>
    """
    return full_html

# --- MAIN APP UI ---

st.title("📝 Lesson Summary Generator")
st.markdown("Generate beautiful, sticky revision notes from your PDF lesson materials.")

# Sidebar
with st.sidebar:
    st.header("Configuration")
    
    api_key = get_api_key()
    if not api_key:
        api_key_input = st.text_input("Gemini API Key", type="password", help="Enter your Google Gemini API Key")
        if api_key_input:
            api_key = api_key_input
    
    st.divider()
    
    grade = st.selectbox("Grade Level", [str(i) for i in range(1, 13)], index=4)
    subject = st.selectbox("Subject", ["Science", "History", "Geography", "Literature", "Biology", "Physics", "Chemistry", "Mathematics", "Other"])
    country = st.selectbox("Region/Curriculum", ["USA", "UK", "India", "Australia", "Canada", "International (IB)", "Other"])
    
    description = st.text_area("Additional Instructions", placeholder="E.g., Focus on the water cycle stages...")
    
    st.divider()
    
    uploaded_file = st.file_uploader("Upload Lesson PDF", type=['pdf'])

# Main Content
if uploaded_file and api_key:
    if st.button("✨ Generate Summary", type="primary", use_container_width=True):
        client = init_client(api_key)
        
        with st.status("Generating Summary...", expanded=True) as status:
            st.write("📄 Analyzing PDF content...")
            
            # 1. Generate Text Content
            data = generate_summary(client, uploaded_file, grade, subject, country, description)
            
            if data:
                st.write("🎨 Creating visualizations...")
                
                # 2. Generate Images for sections
                # We iterate and update the data object with base64 images
                progress_bar = st.progress(0)
                total_sections = sum(len(p['sections']) for p in data['pages'])
                processed_sections = 0
                
                for page in data['pages']:
                    for section in page['sections']:
                        if section.get('imagePrompt') and len(section['imagePrompt']) > 5:
                            img_b64 = generate_image(client, section['imagePrompt'])
                            if img_b64:
                                section['imageBase64'] = base64.b64encode(img_b64).decode('utf-8')
                        processed_sections += 1
                        progress_bar.progress(processed_sections / total_sections)
                
                status.update(label="Summary Generated!", state="complete", expanded=False)
                
                # 3. Render HTML
                html_content = generate_html(data)
                
                # Store in session state to persist
                st.session_state['html_content'] = html_content
                st.session_state['summary_title'] = data.get('title', 'Summary')
            else:
                status.update(label="Generation Failed", state="error")

elif not api_key:
    st.info("Please provide a Gemini API Key to proceed.")
elif not uploaded_file:
    st.info("Please upload a PDF file to start.")

# Display Result if available
if 'html_content' in st.session_state:
    st.divider()
    st.subheader("Preview")
    
    # Download Button
    st.download_button(
        label="📥 Download HTML",
        data=st.session_state['html_content'],
        file_name=f"{st.session_state.get('summary_title', 'summary').replace(' ', '_')}.html",
        mime="text/html"
    )
    
    # Render Preview
    # We use a height that approximates A4 * 2 pages + padding
    st.components.v1.html(st.session_state['html_content'], height=1000, scrolling=True)

