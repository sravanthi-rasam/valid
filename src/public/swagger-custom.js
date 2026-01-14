// Custom script to hide status codes and format Swagger UI
(function() {
  // Ensure execution section is hidden until "Try it out" is clicked
  function ensureExecutionHidden() {
    // Hide execution sections (parameters, request body, execute button) for endpoints without "Try it out"
    const opblocks = document.querySelectorAll('.swagger-ui .opblock.is-open');
    opblocks.forEach(function(opblock) {
      if (!opblock.classList.contains('has-try-it-out')) {
        // Hide execution-related elements but keep description visible
        const executionElements = opblock.querySelectorAll('.parameters, .body-param, .execute-wrapper, .btn-container');
        executionElements.forEach(function(el) {
          el.style.display = 'none';
        });
      }
    });
  }
  
  function hideStatusCodes() {
    // Hide status code columns
    const statusCols = document.querySelectorAll('.swagger-ui .response-col_status');
    statusCols.forEach(function(col) {
      col.style.display = 'none';
    });
    
    // Hide response headers
    const headers = document.querySelectorAll('.swagger-ui .response-headers');
    headers.forEach(function(header) {
      header.style.display = 'none';
    });
    
    // Hide response content type selector
    const contentTypes = document.querySelectorAll('.swagger-ui .response-content-type');
    contentTypes.forEach(function(ct) {
      ct.style.display = 'none';
    });
    
    // Hide response links
    const links = document.querySelectorAll('.swagger-ui .response-col_links');
    links.forEach(function(link) {
      link.style.display = 'none';
    });
    
    // Make response description full width
    const descCols = document.querySelectorAll('.swagger-ui .response-col_description');
    descCols.forEach(function(col) {
      col.style.width = '100%';
    });
  }
  
  // Run on page load
  setTimeout(function() {
    hideStatusCodes();
    ensureExecutionHidden();
  }, 1000);
  
  // Watch for endpoint clicks and ensure execution is hidden
  document.addEventListener('click', function(e) {
    // If clicking on endpoint summary (not Try it out button)
    if (e.target.closest('.opblock-summary') && !e.target.closest('.btn.try-out__btn')) {
      setTimeout(ensureExecutionHidden, 100);
    }
    
    // If clicking Try it out button, allow execution to show
    if (e.target.closest('.btn.try-out__btn')) {
      setTimeout(function() {
        const opblock = e.target.closest('.opblock');
        if (opblock) {
          opblock.classList.add('has-try-it-out');
        }
      }, 100);
    }
    
    // Run on Execute button clicks
    if (e.target.classList.contains('execute') || e.target.closest('.execute')) {
      setTimeout(hideStatusCodes, 500);
    }
  });
  
  // Watch for new responses using MutationObserver
  const observer = new MutationObserver(function(mutations) {
    hideStatusCodes();
  });
  
  // Start observing after Swagger UI loads
  setTimeout(function() {
    if (document.body) {
      observer.observe(document.body, {
        childList: true,
        subtree: true
      });
    }
  }, 2000);
})();

