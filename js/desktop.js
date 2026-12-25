// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Ben Richardson — https://benrichardson.dev
// Additional terms under AGPL-3.0 section 7(b) apply; see ADDITIONAL-TERMS.md.
// ============ DESKTOP ICON SELECTION & DRAGGING ============

import { playSound } from './sound-manager.js';
import { showSadMac, addToTrash } from './system.js';

const GRID_SIZE = 80;
const GRID_PADDING = 10;
const TAP_GUARD_MS = 500;

// Matches the phone breakpoint in app.css
const phoneLayout = window.matchMedia('(max-width: 480px)');

// On phones app.css lays the icons out in rows of four at the bottom of the screen.
// A dragged icon keeps its slot there and is shifted to another cell with `translate`.
// Row 0 is the top row of that layout, so cells further up have negative rows.
const PHONE_COLUMNS = 4;
const PHONE_ROWS = 3;
const phoneCells = new Map();

function phoneHome(icon) {
    const index = Array.from(icon.parentElement.children).indexOf(icon);
    return { col: index % PHONE_COLUMNS, row: Math.floor(index / PHONE_COLUMNS) };
}

function phoneCell(icon) {
    return phoneCells.get(icon) || phoneHome(icon);
}

function phoneMetrics() {
    const grid = document.getElementById('desktop-grid');
    const style = getComputedStyle(grid);
    const rect = grid.getBoundingClientRect();
    const colWidth = parseFloat(style.gridTemplateColumns);
    const iconHeight = parseFloat(style.gridTemplateRows);
    const rowHeight = iconHeight + parseFloat(style.rowGap);
    const menuBottom = document.querySelector('ul[role="menu-bar"]').getBoundingClientRect().bottom;
    return {
        left: rect.left + parseFloat(style.paddingLeft),
        top: rect.top,
        colWidth: colWidth,
        rowHeight: rowHeight,
        iconHeight: iconHeight,
        menuBottom: menuBottom,
        minRow: Math.min(0, -Math.floor((rect.top - menuBottom) / rowHeight))
    };
}

function phoneOffset(icon) {
    const home = phoneHome(icon);
    const cell = phoneCell(icon);
    const m = phoneMetrics();
    return {
        x: (cell.col - home.col) * m.colWidth,
        y: (Math.max(cell.row, m.minRow) - home.row) * m.rowHeight
    };
}

function placePhoneIcon(icon) {
    const offset = phoneOffset(icon);
    icon.style.translate = offset.x || offset.y ? offset.x + 'px ' + offset.y + 'px' : '';
}

// Settle a dropped icon in the nearest cell that is free and not behind a window
function dropPhoneIcon(icon) {
    const m = phoneMetrics();
    const rect = icon.getBoundingClientRect();
    const dropX = rect.left + rect.width / 2;
    const dropY = rect.top + rect.height / 2;

    // Trashed icons count too, so their place is still there when they are restored
    const taken = new Set();
    document.querySelectorAll('.desktop-icon').forEach(function(other) {
        if (other === icon) return;
        const cell = phoneCell(other);
        taken.add(cell.col + ',' + cell.row);
    });

    let best = null;
    let bestDistance = Infinity;
    for (let row = m.minRow; row < PHONE_ROWS; row++) {
        for (let col = 0; col < PHONE_COLUMNS; col++) {
            if (taken.has(col + ',' + row)) continue;
            const x = m.left + (col + 0.5) * m.colWidth;
            const y = m.top + row * m.rowHeight + m.iconHeight / 2;
            const distance = Math.hypot(x - dropX, y - dropY);
            if (distance >= bestDistance) continue;
            const above = document.elementFromPoint(x, y);
            if (above && above.closest('.window')) continue;
            best = { col: col, row: row };
            bestDistance = distance;
        }
    }

    if (best) phoneCells.set(icon, best);
    placePhoneIcon(icon);
}

function layoutPhoneIcons() {
    document.querySelectorAll('.desktop-icon').forEach(function(icon) {
        if (phoneLayout.matches) {
            placePhoneIcon(icon);
        } else {
            icon.style.translate = '';
        }
    });
}

function snapToGrid(value) {
    return Math.round((value - GRID_PADDING) / GRID_SIZE) * GRID_SIZE + GRID_PADDING;
}

function checkTrashCollision(icon) {
    if (icon.id === 'trash-icon') return false;

    const iconRect = icon.getBoundingClientRect();
    const trashRect = document.getElementById('trash-icon').getBoundingClientRect();

    let overlap = !(iconRect.right < trashRect.left ||
                     iconRect.left > trashRect.right ||
                     iconRect.bottom < trashRect.top ||
                     iconRect.top > trashRect.bottom);

    // Phone icons sit almost edge to edge, so there the icon has to be mostly over the Trash
    if (phoneLayout.matches) {
        overlap = Math.abs(iconRect.left - trashRect.left) < trashRect.width / 2 &&
                  Math.abs(iconRect.top - trashRect.top) < trashRect.height / 2;
    }

    if (overlap) {
        phoneCells.delete(icon);
        icon.style.translate = '';
        if (icon.id === 'hd-icon') {
            icon.style.display = 'none';
            addToTrash(icon.id);
            playSound('beep');
            setTimeout(function() {
                showSadMac('0F0001', true);
            }, 300);
            return true;
        }
        playSound('beep');
        icon.style.display = 'none';
        addToTrash(icon.id);
        return true;
    }
    return false;
}

export function initDesktop() {
    document.querySelectorAll('.desktop-icon').forEach(function(icon) {
        let isDragging = false;
        let hasMoved = false;
        let startX, startY, iconStartX, iconStartY;
        let lastTap = 0;
        let phoneStart, phoneBounds;

        icon.addEventListener('mousedown', function(e) {
            if (e.button !== 0) return;
            e.preventDefault();

            const rect = icon.getBoundingClientRect();
            const gridRect = document.getElementById('desktop-grid').getBoundingClientRect();

            startX = e.clientX;
            startY = e.clientY;
            iconStartX = rect.left - gridRect.left;
            iconStartY = rect.top - gridRect.top;

            icon.style.left = iconStartX + 'px';
            icon.style.top = iconStartY + 'px';
            icon.style.right = '';
            icon.style.bottom = '';

            isDragging = true;
            hasMoved = false;
            icon.classList.add('dragging');
        });

        icon.addEventListener('click', function(e) {
            if (hasMoved) {
                e.preventDefault();
                e.stopPropagation();
                return;
            }
            document.querySelectorAll('.desktop-icon').forEach(i => i.classList.remove('selected'));
            this.classList.add('selected');
        });

        document.addEventListener('mousemove', function(e) {
            if (!isDragging) return;

            const deltaX = e.clientX - startX;
            const deltaY = e.clientY - startY;

            if (Math.abs(deltaX) > 5 || Math.abs(deltaY) > 5) {
                hasMoved = true;
            }

            const gridRect = document.getElementById('desktop-grid').getBoundingClientRect();
            let newX = iconStartX + deltaX;
            let newY = iconStartY + deltaY;

            newX = Math.max(GRID_PADDING, Math.min(newX, gridRect.width - GRID_SIZE - GRID_PADDING));
            newY = Math.max(GRID_PADDING, Math.min(newY, gridRect.height - GRID_SIZE - GRID_PADDING));

            icon.style.left = newX + 'px';
            icon.style.top = newY + 'px';
        });

        document.addEventListener('mouseup', function(e) {
            if (!isDragging) return;
            isDragging = false;
            icon.classList.remove('dragging');

            if (hasMoved) {
                if (checkTrashCollision(icon)) return;

                let currentX = parseFloat(icon.style.left);
                let currentY = parseFloat(icon.style.top);

                icon.style.left = snapToGrid(currentX) + 'px';
                icon.style.top = snapToGrid(currentY) + 'px';
            }
        });

        // Touch support
        icon.addEventListener('touchstart', function(e) {
            const touch = e.touches[0];
            isDragging = true;
            hasMoved = false;
            icon.style.transition = ''; // it may still be easing back from the Trash
            icon.classList.add('dragging');

            const rect = icon.getBoundingClientRect();
            const gridRect = document.getElementById('desktop-grid').getBoundingClientRect();

            startX = touch.clientX;
            startY = touch.clientY;
            iconStartX = rect.left - gridRect.left;
            iconStartY = rect.top - gridRect.top;

            if (phoneLayout.matches) {
                const m = phoneMetrics();
                phoneStart = phoneOffset(icon);
                phoneBounds = {
                    minX: -rect.left,
                    maxX: document.documentElement.clientWidth - rect.right,
                    minY: m.menuBottom - rect.top,
                    maxY: gridRect.bottom - rect.bottom
                };
                return;
            }

            icon.style.left = iconStartX + 'px';
            icon.style.top = iconStartY + 'px';
            icon.style.right = '';
            icon.style.bottom = '';
        }, { passive: true });

        icon.addEventListener('touchmove', function(e) {
            if (!isDragging) return;
            const touch = e.touches[0];

            const deltaX = touch.clientX - startX;
            const deltaY = touch.clientY - startY;

            if (Math.abs(deltaX) > 5 || Math.abs(deltaY) > 5) {
                hasMoved = true;
            }

            if (phoneLayout.matches) {
                if (!hasMoved) return;
                const x = Math.max(phoneBounds.minX, Math.min(deltaX, phoneBounds.maxX));
                const y = Math.max(phoneBounds.minY, Math.min(deltaY, phoneBounds.maxY));
                icon.style.translate = (phoneStart.x + x) + 'px ' + (phoneStart.y + y) + 'px';
                return;
            }

            const gridRect = document.getElementById('desktop-grid').getBoundingClientRect();
            let newX = iconStartX + deltaX;
            let newY = iconStartY + deltaY;

            newX = Math.max(GRID_PADDING, Math.min(newX, gridRect.width - GRID_SIZE - GRID_PADDING));
            newY = Math.max(GRID_PADDING, Math.min(newY, gridRect.height - GRID_SIZE - GRID_PADDING));

            icon.style.left = newX + 'px';
            icon.style.top = newY + 'px';
        }, { passive: true });

        icon.addEventListener('touchend', function(e) {
            if (!isDragging) return;
            isDragging = false;
            icon.classList.remove('dragging');

            if (hasMoved) {
                if (checkTrashCollision(icon)) return;
                if (phoneLayout.matches) {
                    dropPhoneIcon(icon);
                    return;
                }

                let currentX = parseFloat(icon.style.left);
                let currentY = parseFloat(icon.style.top);

                icon.style.left = snapToGrid(currentX) + 'px';
                icon.style.top = snapToGrid(currentY) + 'px';
                return;
            }

            // A single tap opens the icon. Cancelling the emulated mouse events stops
            // a double tap from opening it twice.
            e.preventDefault();
            const now = Date.now();
            if (now - lastTap < TAP_GUARD_MS) return;
            lastTap = now;
            if (icon.ondblclick) icon.ondblclick();
        });

        icon.addEventListener('touchcancel', function() {
            isDragging = false;
            icon.classList.remove('dragging');
            if (phoneLayout.matches) placePhoneIcon(icon);
        });
    });

    window.addEventListener('resize', layoutPhoneIcons);

    document.addEventListener('click', function(e) {
        if (!e.target.closest('.desktop-icon')) {
            document.querySelectorAll('.desktop-icon').forEach(i => i.classList.remove('selected'));
        }
    });

    // Mobile menu handling
    initMobileMenu();
}

function initMobileMenu() {
    const menuItems = document.querySelectorAll('ul[role="menu-bar"] > [role="menu-item"][aria-haspopup="true"]');

    function closeAllMenus() {
        menuItems.forEach(function(item) {
            item.classList.remove('menu-open');
        });
    }

    document.querySelectorAll('ul[role="menu"] a').forEach(function(link) {
        link.addEventListener('click', function() {
            const parentMenuItem = this.closest('ul[role="menu-bar"] > [role="menu-item"]');
            if (parentMenuItem) {
                parentMenuItem.blur();
            }
            closeAllMenus();
        });
    });

    menuItems.forEach(function(menuItem) {
        menuItem.addEventListener('click', function(e) {
            if (e.target.closest('ul[role="menu"] a')) {
                closeAllMenus();
                return;
            }

            e.preventDefault();
            e.stopPropagation();

            const isOpen = this.classList.contains('menu-open');
            closeAllMenus();

            if (!isOpen) {
                this.classList.add('menu-open');
            }
        });
    });

    document.addEventListener('click', function(e) {
        if (!e.target.closest('ul[role="menu-bar"]')) {
            closeAllMenus();
        }
    });

    document.addEventListener('touchstart', function(e) {
        if (!e.target.closest('ul[role="menu-bar"]')) {
            closeAllMenus();
        }
    }, { passive: true });
}
