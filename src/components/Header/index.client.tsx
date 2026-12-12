'use client'

import { Cart } from '@/components/Cart'
import { OpenCartButton } from '@/components/Cart/OpenCart'
import { CMSLink } from '@/components/Link'
import { playSleighBells } from '@/components/SleighBells'
import { SearchModal } from '@/components/Search'
import { cn } from '@/utilities/cn'
import Image from 'next/image'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Suspense, useLayoutEffect, useRef, type MouseEvent } from 'react'

import { MobileMenu } from './MobileMenu'
import type { Header } from 'src/payload-types'

type Props = {
  header: Header
}

function positionSleigh(nav: HTMLUListElement, link: HTMLAnchorElement) {
  const { left, width } = link.getBoundingClientRect()
  nav.style.setProperty('--sleigh-x', `${left + width / 2 - nav.getBoundingClientRect().left}px`)
}

export function HeaderClient({ header }: Props) {
  const menu = header.navItems || []
  const pathname = usePathname()
  const navRef = useRef<HTMLUListElement>(null)

  function handleMenuClick(event: MouseEvent<HTMLUListElement>) {
    if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    const link = event.target instanceof Element ? event.target.closest('a') : null
    if (
      !link ||
      link.target ||
      link.origin !== window.location.origin ||
      link.pathname === pathname
    )
      return

    if (event.currentTarget === navRef.current) positionSleigh(event.currentTarget, link)

    playSleighBells()
  }

  useLayoutEffect(() => {
    const nav = navRef.current
    if (!nav) return

    // Match the rendered CMS URLs, including references and nested storefront routes.
    const links = Array.from(nav.querySelectorAll('a'))
    const section = pathname.startsWith('/products/') ? '/shop' : pathname
    const current = links
      .filter(
        ({ origin, pathname: path }) =>
          origin === window.location.origin && (section === path || section.startsWith(path + '/')),
      )
      .sort((a, b) => b.pathname.length - a.pathname.length)[0]

    if (!current) {
      nav.style.removeProperty('--sleigh-x')
      return
    }

    current.setAttribute('aria-current', current.pathname === pathname ? 'page' : 'location')
    const align = () => positionSleigh(nav, current)
    align()
    const observer = new ResizeObserver(align)
    observer.observe(nav)
    links.forEach((link) => observer.observe(link))
    return () => {
      observer.disconnect()
      current.removeAttribute('aria-current')
    }
  }, [pathname, header.navItems])

  return (
    <header className={cn('site-header', pathname === '/' ? 'sticky top-0 z-30' : 'relative z-20')}>
      <nav aria-label="Main navigation" className="header-shell">
        <div className="header-mobile-menu md:hidden">
          <Suspense fallback={null}>
            <MobileMenu menu={menu} onMenuClick={handleMenuClick} />
          </Suspense>
        </div>

        <Link aria-label="Honeylooms home" className="header-brand" href="/">
          <Image
            alt="Honeylooms"
            className="header-logo"
            height={75}
            priority
            src="/Honeylooms Full Logo.png"
            width={1000}
          />
        </Link>

        {menu.length ? (
          <ul className="header-primary-nav" ref={navRef} onClickCapture={handleMenuClick}>
            {menu.map((item) => (
              <li key={item.id}>
                <CMSLink {...item.link} appearance="nav" className="navLink" size="clear" />
              </li>
            ))}
          </ul>
        ) : null}

        <div className="header-actions">
          <SearchModal />
          <Suspense fallback={<OpenCartButton />}>
            <Cart />
          </Suspense>
        </div>
      </nav>
    </header>
  )
}
