import { mdiDotsCircle, mdiRulerSquareCompass, mdiSquareRoundedBadgeOutline } from "@mdi/js";
import { Link, useLocation, useNavigate } from "react-router";
import { AppData } from "../core/app";
import { useMemo } from "react";
import Icon from "./icon";

type Route = {
  name: string,
  home: string,
  tip: string,
  icon: string,
  sections: string[]
};

const inclusions: Route[] = [
  { name: 'Home', home: '/', tip: 'Trade & Analyze', icon: mdiRulerSquareCompass, sections: ['', 'markets', 'market', 'swap'] },
  { name: 'Wallet', home: '/account', tip: 'Account & Blockchain', icon: mdiSquareRoundedBadgeOutline, sections: ['account', 'vault', 'explorer', 'approve', 'block', 'transaction', 'program', 'token'] },
  { name: 'More', home: '/settings', tip: 'Info & Settings', icon: mdiDotsCircle, sections: ['settings', 'terms-of-use', 'privacy-policy'] }
];

export function Navbar() {
  const location = useLocation();
  const navigate = useNavigate();
  const routes = useMemo(() => {
    const segment = '/' + (location.pathname.split('/')[1] || '');
    const match = inclusions.find((item) => item.sections.indexOf(segment.slice(1).toLowerCase()) != -1);
    return inclusions.map((item) => ({
      ...item,
      selected: match == item,
      inner: match == item && item.home != location.pathname
    }));
  }, [location.pathname]);

  AppData.state.setNavigation = navigate;
  if (!routes)
    return <></>;

  return (
    <nav className="tabbar" role="navigation">
      {
        routes.map((item) =>
          item.selected && !item.inner ?
          <button
            key={item.name}
            className="active"
            aria-current="page"
            title={item.tip}
          >
            <Icon path={item.icon} size={1} />
            <span>{item.name}</span>
          </button> :
          <Link
            key={item.name}
            to={item.home}
            className={ [ item.selected ? 'active' : '', item.inner ? 'inner' : '' ].filter(Boolean).join(' ')}
            title={ item.selected && item.inner ? 'Back to ' + item.name : item.tip }
          >
            <Icon path={item.icon} size={1} />
            <span>{item.name}</span>
          </Link>
        )
      }
    </nav>
  );
}
