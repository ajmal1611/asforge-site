/* Applies the saved colour palette before the page paints (home page). Stores one word only, in this browser. */
(function () { try { var k = localStorage.getItem('asf-theme'); if (k && k !== 'violet' && /^[a-z]+$/.test(k)) document.documentElement.setAttribute('data-theme', k); } catch (e) {} })();
